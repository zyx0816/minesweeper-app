/**
 * 端到端冒烟测试（零依赖）：
 * 启动本地静态服务器 + 无头 Edge/Chrome，通过 Chrome DevTools Protocol 驱动真实页面。
 * 运行：npm run smoke
 * 覆盖：初始渲染、首击安全、计时、插旗、难度切换、重开、主题/音效开关、
 *       玩法弹窗、键盘操作、失败弹窗、Service Worker 与离线重载。
 * 可用环境变量 BROWSER_PATH 指定浏览器可执行文件路径。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const HTTP_PORT = 4188;
const CDP_PORT = 9333;
const BASE_URL = `http://127.0.0.1:${HTTP_PORT}/`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('找不到 Edge / Chrome，请用环境变量 BROWSER_PATH 指定浏览器可执行文件');
}

async function waitFor(fn, { timeout = 15000, interval = 150, label = '条件' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}${lastError ? `（${lastError.message}）` : ''}`);
}

/** 极简 CDP WebSocket 客户端（Node 22+ 自带全局 WebSocket） */
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')));
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id && this.pending.has(message.id)) {
          const { resolve: res, reject: rej } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) rej(new Error(`${message.error.message} (${message.error.code})`));
          else res(message.result);
        } else if (message.method) {
          const handlers = this.listeners.get(message.method);
          if (handlers) for (const handler of handlers) handler(message.params);
        }
      });
      ws.addEventListener('close', () => {
        for (const { reject: rej } of this.pending.values()) rej(new Error('CDP 连接已关闭'));
        this.pending.clear();
      });
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* 忽略 */
    }
  }
}

async function main() {
  const browserPath = findBrowser();
  const profileDir = mkdtempSync(path.join(os.tmpdir(), 'minesweeper-smoke-'));
  let server = null;
  let browser = null;
  let client = null;
  let exitCode = 0;

  try {
    // 1) 启动静态服务器
    server = spawn(process.execPath, ['scripts/serve.mjs', '--port', String(HTTP_PORT)], {
      cwd: projectRoot,
      stdio: 'ignore',
    });
    await waitFor(async () => (await fetch(BASE_URL)).ok, { label: '本地服务器启动' });

    // 2) 启动无头浏览器并连接 CDP
    browser = spawn(
      browserPath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--mute-audio',
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${CDP_PORT}`,
        '--remote-allow-origins=*',
        '--window-size=1280,900',
        'about:blank',
      ],
      { stdio: 'ignore' }
    );
    await waitFor(async () => (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok, {
      label: '浏览器远程调试端口',
    });
    const pageTarget = await waitFor(
      async () => {
        const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
        const targets = await response.json();
        return targets.find((target) => target.type === 'page') || null;
      },
      { label: '页面调试目标' }
    );

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Log.enable');

    const pageErrors = [];
    client.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(
        params.exceptionDetails.exception?.description || params.exceptionDetails.text || '未知异常'
      );
    });
    client.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        pageErrors.push(params.args.map((a) => a.value ?? a.description).join(' '));
      }
    });
    client.on('Log.entryAdded', (params) => {
      if (params.entry.level === 'error') pageErrors.push(params.entry.text);
    });

    const loadPromise = new Promise((resolve) => client.on('Page.loadEventFired', resolve));
    await client.send('Page.navigate', { url: BASE_URL });
    await loadPromise;
    await sleep(400);

    async function evaluate(expression) {
      const result = await client.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(
          result.exceptionDetails.exception?.description || result.exceptionDetails.text
        );
      }
      return result.result.value;
    }

    /* ---------- 用例 1：初始渲染 ---------- */
    const initial = await evaluate(`(() => ({
      cells: document.querySelectorAll('.cell').length,
      rows: document.querySelectorAll('.board-row').length,
      mines: document.getElementById('mine-count').textContent,
      timer: document.getElementById('timer').textContent,
      pressed: document.querySelector('.difficulty-btn[aria-pressed="true"]')?.dataset.difficulty,
      title: document.title,
    }))()`);
    assert.equal(initial.cells, 81);
    assert.equal(initial.rows, 9);
    assert.equal(initial.mines, '010');
    assert.equal(initial.timer, '000');
    assert.equal(initial.pressed, 'beginner');
    console.log('✔ 初始渲染：9×9 棋盘 / 010 雷 / 000 秒');

    /* ---------- 用例 2：首击安全 + 计时启动 ---------- */
    await evaluate(`document.querySelector('.cell[data-index="40"]').click(); true`);
    await sleep(1200);
    const afterFirst = await evaluate(`(() => ({
      revealed: document.querySelectorAll('.cell.revealed').length,
      exploded: document.querySelectorAll('.cell.exploded').length,
      dialogOpen: document.getElementById('result-dialog').open,
      timer: document.getElementById('timer').textContent,
      face: document.getElementById('face-btn').textContent,
    }))()`);
    assert.equal(afterFirst.exploded, 0, '首击不应踩雷');
    assert.ok(afterFirst.revealed >= 1, '首击应至少翻开一格');
    assert.equal(afterFirst.dialogOpen, false);
    assert.notEqual(afterFirst.timer, '000', '首击后计时器应立即开始计时');
    assert.equal(afterFirst.face, '🙂');
    console.log(`✔ 首击安全：翻开 ${afterFirst.revealed} 格，计时 ${afterFirst.timer} 秒`);

    /* ---------- 用例 3：右键插旗 ---------- */
    const flagResult = await evaluate(`(() => {
      const target = document.querySelector('.cell:not(.revealed):not(.flagged)');
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      const flagged = target.classList.contains('flagged');
      const mines = document.getElementById('mine-count').textContent;
      target.click();
      return { flagged, mines, stillHidden: !target.classList.contains('revealed') };
    })()`);
    assert.equal(flagResult.flagged, true);
    assert.equal(flagResult.mines, '009');
    assert.equal(flagResult.stillHidden, true, '已插旗的格子不应被翻开');
    console.log('✔ 右键标旗：剩余雷数 009，已插旗格点击后保持未翻开');

    /* ---------- 用例 3b：触屏长按插旗 ---------- */
    await evaluate(`(() => {
      const target = document.querySelector('.cell:not(.revealed):not(.flagged)');
      const rect = target.getBoundingClientRect();
      window.__longPressTarget = target;
      target.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          pointerType: 'touch',
          button: 0,
          pointerId: 7,
          clientX: rect.x + rect.width / 2,
          clientY: rect.y + rect.height / 2,
        })
      );
      return true;
    })()`);
    await sleep(600);
    const longPressResult = await evaluate(`(() => {
      const target = window.__longPressTarget;
      const flagged = target.classList.contains('flagged');
      const mines = document.getElementById('mine-count').textContent;
      target.click(); // 长按松手后紧跟的 click 应被吞掉，不能取消旗子或翻开
      const stillFlagged = target.classList.contains('flagged');
      target.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 7 })
      );
      delete window.__longPressTarget;
      return { flagged, mines, stillFlagged };
    })()`);
    assert.equal(longPressResult.flagged, true, '长按约 0.45 秒后应插旗');
    assert.equal(longPressResult.mines, '008');
    assert.equal(longPressResult.stillFlagged, true, '长按后的 click 应被抑制');
    console.log('✔ 触屏长按插旗：长按生效，后续 click 被正确吞掉');

    /* ---------- 用例 4：难度切换 ---------- */
    const expertResult = await evaluate(`(() => {
      document.querySelector('.difficulty-btn[data-difficulty="expert"]').click();
      const firstCell = document.querySelector('.cell');
      return {
        cells: document.querySelectorAll('.cell').length,
        mines: document.getElementById('mine-count').textContent,
        pressed: document.querySelector('.difficulty-btn[aria-pressed="true"]').dataset.difficulty,
        cellSize: parseFloat(getComputedStyle(firstCell).width),
        revealed: document.querySelectorAll('.cell.revealed').length,
        saved: JSON.parse(localStorage.getItem('minesweeper-app:v1')).settings.lastDifficulty,
      };
    })()`);
    assert.equal(expertResult.cells, 480);
    assert.equal(expertResult.mines, '099');
    assert.equal(expertResult.pressed, 'expert');
    assert.equal(expertResult.revealed, 0);
    assert.equal(expertResult.saved, 'expert');
    assert.ok(expertResult.cellSize >= 16, '格子尺寸不应小于 16px');
    console.log(`✔ 高级难度：16×30 / 480 格 / 099 雷，格子 ${expertResult.cellSize}px`);

    const backResult = await evaluate(`(() => {
      document.querySelector('.difficulty-btn[data-difficulty="beginner"]').click();
      return {
        cells: document.querySelectorAll('.cell').length,
        mines: document.getElementById('mine-count').textContent,
        saved: JSON.parse(localStorage.getItem('minesweeper-app:v1')).settings.lastDifficulty,
      };
    })()`);
    assert.equal(backResult.cells, 81);
    assert.equal(backResult.mines, '010');
    assert.equal(backResult.saved, 'beginner');
    console.log('✔ 切回初级：难度记忆写入本地存储');

    /* ---------- 用例 5：笑脸重开 ---------- */
    const restart = await evaluate(`(() => {
      document.querySelector('.cell[data-index="0"]').click();
      const before = document.querySelectorAll('.cell.revealed').length;
      document.getElementById('face-btn').click();
      return {
        before,
        revealed: document.querySelectorAll('.cell.revealed').length,
        timer: document.getElementById('timer').textContent,
        mines: document.getElementById('mine-count').textContent,
        face: document.getElementById('face-btn').textContent,
      };
    })()`);
    assert.ok(restart.before >= 1);
    assert.equal(restart.revealed, 0);
    assert.equal(restart.timer, '000');
    assert.equal(restart.mines, '010');
    assert.equal(restart.face, '🙂');
    console.log('✔ 点击笑脸重开：棋盘、计时、计数全部复位');

    /* ---------- 用例 6：主题 / 音效 / 标旗模式 ---------- */
    const toggles = await evaluate(`(() => {
      const before = document.documentElement.dataset.theme;
      document.getElementById('theme-btn').click();
      const after = document.documentElement.dataset.theme;
      const savedTheme = JSON.parse(localStorage.getItem('minesweeper-app:v1')).settings.theme;
      document.getElementById('sound-btn').click();
      const soundPressed = document.getElementById('sound-btn').getAttribute('aria-pressed');
      const savedSound = JSON.parse(localStorage.getItem('minesweeper-app:v1')).settings.sound;
      document.getElementById('sound-btn').click();
      document.getElementById('flag-mode-btn').click();
      const flagMode = document.getElementById('flag-mode-btn').getAttribute('aria-pressed');
      document.getElementById('flag-mode-btn').click();
      document.getElementById('theme-btn').click();
      return {
        before,
        after,
        savedTheme,
        soundPressed,
        savedSound,
        flagMode,
        restoredTheme: document.documentElement.dataset.theme,
      };
    })()`);
    assert.notEqual(toggles.before, toggles.after);
    assert.equal(toggles.savedTheme, toggles.after);
    assert.equal(toggles.soundPressed, 'false');
    assert.equal(toggles.savedSound, false);
    assert.equal(toggles.flagMode, 'true');
    assert.equal(toggles.restoredTheme, toggles.before);
    console.log('✔ 主题 / 音效 / 标旗模式开关与本地持久化正常');

    /* ---------- 用例 6b：标旗模式行为 ---------- */
    const flagModeTest = await evaluate(`(() => {
      const target = document.querySelector('.cell:not(.revealed):not(.flagged)');
      const button = document.getElementById('flag-mode-btn');
      button.click(); // 开启标旗模式
      target.click();
      const flagged = target.classList.contains('flagged');
      target.click();
      const unflagged = !target.classList.contains('flagged');
      button.click(); // 关闭标旗模式
      return {
        flagged,
        unflagged,
        modeOff: button.getAttribute('aria-pressed'),
        mines: document.getElementById('mine-count').textContent,
      };
    })()`);
    assert.equal(flagModeTest.flagged, true, '标旗模式下点击应插旗');
    assert.equal(flagModeTest.unflagged, true, '标旗模式下再次点击应取消插旗');
    assert.equal(flagModeTest.modeOff, 'false');
    assert.equal(flagModeTest.mines, '010');
    console.log('✔ 标旗模式：点击插旗 / 取消插旗，关闭后恢复正常');

    /* ---------- 用例 7：玩法说明弹窗 ---------- */
    const help = await evaluate(`(() => {
      document.getElementById('help-btn').click();
      const opened = document.getElementById('help-dialog').open;
      document.getElementById('help-close').click();
      return { opened, closed: !document.getElementById('help-dialog').open };
    })()`);
    assert.equal(help.opened, true);
    assert.equal(help.closed, true);
    console.log('✔ 玩法说明弹窗可正常打开与关闭');

    /* ---------- 用例 8：键盘操作 ---------- */
    const keyboard = await evaluate(`(() => {
      const first = document.querySelector('.cell[data-index="0"]');
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const afterRight = document.activeElement.dataset.index;
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
      const flagged = document.activeElement.classList.contains('flagged');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
      return {
        afterRight,
        flagged,
        mines: document.getElementById('mine-count').textContent,
        focusAfterReset: document.activeElement.dataset.index,
      };
    })()`);
    assert.equal(keyboard.afterRight, '1');
    assert.equal(keyboard.flagged, true);
    assert.equal(keyboard.mines, '010');
    assert.equal(keyboard.focusAfterReset, '0');
    console.log('✔ 键盘：方向键移动焦点、F 标旗、R 重开并聚焦首格');

    /* ---------- 用例 9：失败弹窗与「再来一局」 ---------- */
    let endState = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      endState = await evaluate(`(() => {
        const cells = Array.from(document.querySelectorAll('.cell'));
        for (const cell of cells) {
          if (document.getElementById('result-dialog').open) break;
          if (cell.classList.contains('revealed') || cell.classList.contains('flagged')) continue;
          cell.click();
        }
        return {
          open: document.getElementById('result-dialog').open,
          title: document.getElementById('result-title').textContent,
          mines: document.querySelectorAll('.cell.revealed.mine').length,
          exploded: document.querySelectorAll('.cell.exploded').length,
          face: document.getElementById('face-btn').textContent,
        };
      })()`);
      if (endState.title === '踩到地雷了') break;
      // 极小概率盲点全对直接通关：点「再来一局」继续寻找踩雷场景
      await evaluate(`document.getElementById('result-play-again').click(); true`);
    }
    assert.equal(endState.open, true);
    assert.equal(endState.title, '踩到地雷了', '连续点击后应触发失败弹窗');
    assert.ok(endState.mines >= 1, '失败后应展示地雷');
    assert.equal(endState.exploded, 1, '应恰好有一个爆炸格');
    assert.equal(endState.face, '😵');
    console.log(`✔ 踩雷流程：失败弹窗 + 展示 ${endState.mines} 颗地雷`);

    const playAgain = await evaluate(`(() => {
      document.getElementById('result-play-again').click();
      return {
        dialogOpen: document.getElementById('result-dialog').open,
        revealed: document.querySelectorAll('.cell.revealed').length,
        mines: document.getElementById('mine-count').textContent,
        face: document.getElementById('face-btn').textContent,
        activeIndex:
          document.activeElement && document.activeElement.dataset
            ? document.activeElement.dataset.index
            : null,
      };
    })()`);
    assert.equal(playAgain.dialogOpen, false);
    assert.equal(playAgain.revealed, 0);
    assert.equal(playAgain.mines, '010');
    assert.equal(playAgain.face, '🙂');
    assert.equal(playAgain.activeIndex, '0');
    console.log('✔ 「再来一局」关闭弹窗、重置棋盘并聚焦首格');

    /* ---------- 页面错误检查 ---------- */
    assert.deepEqual(pageErrors, [], `页面出现 JS 错误：\n${pageErrors.join('\n')}`);
    console.log('✔ 全流程无控制台错误 / 未捕获异常');

    /* ---------- 用例 10：Service Worker 与离线可用 ---------- */
    const swState = await evaluate(`Promise.race([
      navigator.serviceWorker.ready.then((reg) => ({ active: !!reg.active, scope: reg.scope })),
      new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
    ])`);
    assert.ok(swState && swState.active, 'Service Worker 应注册并激活');
    console.log(`✔ Service Worker 已激活：${swState.scope}`);

    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    const offlineLoad = new Promise((resolve) => client.on('Page.loadEventFired', resolve));
    await client.send('Page.reload', {});
    await Promise.race([offlineLoad, sleep(8000)]);
    await sleep(600);
    const offlineState = await evaluate(`(() => {
      try {
        return {
          title: document.title,
          cells: document.querySelectorAll('.cell').length,
          mines: document.getElementById('mine-count')?.textContent || null,
        };
      } catch (error) {
        return { error: String(error) };
      }
    })()`);
    assert.equal(offlineState.title, '扫雷 · Minesweeper');
    assert.equal(offlineState.cells, 81);
    assert.equal(offlineState.mines, '010');
    console.log('✔ 断网后刷新：Service Worker 离线回退渲染正常');

    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    console.log('\n全部冒烟用例通过 🎉');
  } catch (error) {
    exitCode = 1;
    console.error('✖ 冒烟测试失败：', error && error.stack ? error.stack : error);
  } finally {
    if (client) client.close();
    if (browser) browser.kill();
    if (server) server.kill();
    await sleep(500);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* 浏览器可能仍占用临时目录，忽略 */
    }
  }

  process.exit(exitCode);
}

main();
