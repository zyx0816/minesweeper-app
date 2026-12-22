/**
 * 可选工具：用无头 Edge/Chrome + CDP 生成 README / 应用商店用截图。
 * 运行：npm run shots
 * 输出：docs/screenshot-desktop.png、docs/screenshot-desktop-dark.png、docs/screenshot-mobile.png
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const docsDir = path.join(projectRoot, 'docs');
const HTTP_PORT = 4189;
const CDP_PORT = 9334;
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

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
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
}

async function main() {
  mkdirSync(docsDir, { recursive: true });
  const profileDir = mkdtempSync(path.join(os.tmpdir(), 'minesweeper-shots-'));
  let server = null;
  let browser = null;
  let client = null;

  try {
    server = spawn(process.execPath, ['scripts/serve.mjs', '--port', String(HTTP_PORT)], {
      cwd: projectRoot,
      stdio: 'ignore',
    });
    await waitFor(async () => (await fetch(BASE_URL)).ok, { label: '本地服务器启动' });

    browser = spawn(
      findBrowser(),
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
        const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
        return targets.find((target) => target.type === 'page') || null;
      },
      { label: '页面调试目标' }
    );

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    let loaded = new Promise((resolve) => client.on('Page.loadEventFired', resolve));
    await client.send('Page.navigate', { url: BASE_URL });
    await loaded;
    await sleep(500);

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

    async function capture(file) {
      const { data } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      writeFileSync(path.join(docsDir, file), Buffer.from(data, 'base64'));
      console.log(`已生成 docs/${file}`);
    }

    // 桌面端：翻开中心格，再插两面旗，展示真实对局画面
    await evaluate(`(() => {
      document.querySelector('.cell[data-index="40"]').click();
      for (const index of [10, 70]) {
        const cell = document.querySelector('.cell[data-index="' + index + '"]');
        if (cell && !cell.classList.contains('revealed')) {
          cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        }
      }
      return true;
    })()`);
    await sleep(300);
    await capture('screenshot-desktop.png');

    // 深色主题
    await evaluate(`document.getElementById('theme-btn').click(); true`);
    await sleep(300);
    await capture('screenshot-desktop-dark.png');
    await evaluate(`document.getElementById('theme-btn').click(); true`);

    // 移动端：真实设备宽度 390 CSS px，2x 像素密度
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    loaded = new Promise((resolve) => client.on('Page.loadEventFired', resolve));
    await client.send('Page.reload', {});
    await loaded;
    await sleep(500);
    await evaluate(`document.querySelector('.cell[data-index="40"]').click(); true`);
    await sleep(300);
    await capture('screenshot-mobile.png');

    const metrics = await evaluate(`({
      innerWidth,
      innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      boardWrapWidth: document.getElementById('board-wrap').clientWidth,
      boardWidth: document.getElementById('board').scrollWidth,
      cellSize: getComputedStyle(document.querySelector('.cell')).width,
    })`);
    console.log('移动端视口信息：', JSON.stringify(metrics));
  } catch (error) {
    console.error('生成截图失败：', error);
    process.exitCode = 1;
  } finally {
    if (client && client.ws) {
      try {
        client.ws.close();
      } catch {
        /* 忽略 */
      }
    }
    if (browser) browser.kill();
    if (server) server.kill();
    await sleep(500);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* 忽略 */
    }
  }
}

main();
