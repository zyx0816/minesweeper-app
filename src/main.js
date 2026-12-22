/**
 * 扫雷 UI 主逻辑：
 * 负责 DOM 渲染、鼠标 / 触屏 / 键盘交互、计时、最佳纪录、主题、音效与 PWA 注册。
 * 游戏规则全部在 src/game.js（无 DOM 依赖，可独立跑单元测试）。
 */
import {
  MinesweeperGame,
  DIFFICULTY_PRESETS,
  DIFFICULTY_ORDER,
  STATUS,
} from './game.js';
import { loadState, saveState } from './storage.js';
import { playSound } from './audio.js';

/* ---------- DOM 引用 ---------- */
const byId = (id) => document.getElementById(id);
const el = {
  difficultyGroup: byId('difficulty-group'),
  flagModeBtn: byId('flag-mode-btn'),
  mineCount: byId('mine-count'),
  faceBtn: byId('face-btn'),
  timer: byId('timer'),
  boardWrap: byId('board-wrap'),
  board: byId('board'),
  boardHint: byId('board-hint'),
  soundBtn: byId('sound-btn'),
  themeBtn: byId('theme-btn'),
  helpBtn: byId('help-btn'),
  footerHelpBtn: byId('footer-help-btn'),
  installBtn: byId('install-btn'),
  resultDialog: byId('result-dialog'),
  resultEmoji: byId('result-emoji'),
  resultTitle: byId('result-title'),
  resultMessage: byId('result-message'),
  resultPlayAgain: byId('result-play-again'),
  resultClose: byId('result-close'),
  helpDialog: byId('help-dialog'),
  helpClose: byId('help-close'),
  themeColorMeta: byId('theme-color-meta'),
};

/* ---------- 运行状态 ---------- */
const appState = loadState(); // { settings, stats }，只存在本机
let difficultyId = appState.settings.lastDifficulty || 'beginner';
let game = createGame(difficultyId);
let cellEls = [];
let focusPos = { r: 0, c: 0 };
let flagMode = false;
let playRecorded = false;
let suppressClickUntil = 0;
let touchPress = null;
let lastPointerType = 'mouse';

let timerRunning = false;
let timerStart = 0;
let timerHandle = null;
let finalSeconds = 0;

const MIN_CELL = 16;
const MAX_CELL = 44;
const CELL_GAP = 2;
const LONG_PRESS_MS = 450;

/* ---------- 通用小工具 ---------- */
function createGame(id) {
  const preset = DIFFICULTY_PRESETS[id] || DIFFICULTY_PRESETS.beginner;
  return new MinesweeperGame({ rows: preset.rows, cols: preset.cols, mines: preset.mines });
}

function soundOn() {
  return appState.settings.sound !== false;
}

function play(name) {
  playSound(name, soundOn());
}

/** 经典三位数字计数器，允许负数（多插旗时） */
function formatCounter(value) {
  if (value < 0) return '-' + String(Math.min(99, Math.abs(value))).padStart(2, '0');
  return String(Math.min(999, value)).padStart(3, '0');
}

function formatSeconds(seconds) {
  return seconds <= 0 ? '不到 1 秒' : `${seconds} 秒`;
}

function indexFromEvent(event) {
  const cell = event.target && event.target.closest ? event.target.closest('.cell') : null;
  return cell ? Number(cell.dataset.index) : -1;
}

/* ---------- 主题 ---------- */
function systemTheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function resolveTheme() {
  const pref = appState.settings.theme;
  return pref === 'light' || pref === 'dark' ? pref : systemTheme();
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === 'dark';
  el.themeBtn.textContent = dark ? '☀️' : '🌙';
  el.themeBtn.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题');
  if (el.themeColorMeta) {
    el.themeColorMeta.setAttribute('content', dark ? '#0b1220' : '#f1f5f9');
  }
}

function toggleTheme() {
  const next = resolveTheme() === 'dark' ? 'light' : 'dark';
  appState.settings.theme = next;
  applyTheme(next);
  saveState(appState);
}

/* ---------- 音效按钮 ---------- */
function updateSoundButton() {
  const on = soundOn();
  el.soundBtn.textContent = on ? '🔊' : '🔇';
  el.soundBtn.setAttribute('aria-pressed', String(on));
  el.soundBtn.setAttribute('aria-label', on ? '关闭音效' : '开启音效');
  el.soundBtn.title = on ? '音效：开' : '音效：关';
}

function toggleSound() {
  appState.settings.sound = !soundOn();
  updateSoundButton();
  saveState(appState);
  if (soundOn()) play('reveal');
}

/* ---------- 难度选择 ---------- */
function buildDifficultyButtons() {
  el.difficultyGroup.innerHTML = '';
  for (const id of DIFFICULTY_ORDER) {
    const preset = DIFFICULTY_PRESETS[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'difficulty-btn';
    btn.dataset.difficulty = id;
    btn.setAttribute('aria-pressed', String(id === difficultyId));

    const name = document.createElement('span');
    name.className = 'difficulty-name';
    name.textContent = preset.label;

    const meta = document.createElement('span');
    meta.className = 'difficulty-meta';
    meta.textContent = `${preset.rows}×${preset.cols} · ${preset.mines} 雷`;

    const best = document.createElement('span');
    best.className = 'difficulty-best';
    best.dataset.bestFor = id;

    btn.append(name, meta, best);
    btn.addEventListener('click', () => selectDifficulty(id));
    el.difficultyGroup.appendChild(btn);
  }
  updateBestLabels();
}

function updateBestLabels() {
  for (const id of DIFFICULTY_ORDER) {
    const label = el.difficultyGroup.querySelector(`[data-best-for="${id}"]`);
    if (!label) continue;
    const stats = appState.stats[id];
    const best = stats ? stats.bestTime : null;
    label.textContent = best == null ? '最佳 —' : `最佳 ${best} 秒`;
  }
}

function selectDifficulty(id) {
  if (!DIFFICULTY_PRESETS[id] || id === difficultyId) return;
  difficultyId = id;
  appState.settings.lastDifficulty = id;
  saveState(appState);
  for (const btn of el.difficultyGroup.querySelectorAll('.difficulty-btn')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.difficulty === id));
  }
  startNewGame({ focusBoard: false });
}

/* ---------- 标旗模式 ---------- */
function hintText() {
  if (flagMode) return '标旗模式已开启：点击格子插旗 / 取消插旗，关闭后点击可翻开';
  return '点击翻开 · 右键 / 长按标旗 · 数字上双击快捷展开 · 方向键可移动';
}

function setFlagMode(on) {
  flagMode = Boolean(on);
  el.flagModeBtn.setAttribute('aria-pressed', String(flagMode));
  el.boardHint.textContent = hintText();
}

/* ---------- 棋盘渲染 ---------- */
function buildBoard() {
  el.board.style.setProperty('--cols', String(game.cols));
  el.board.setAttribute('aria-rowcount', String(game.rows));
  el.board.setAttribute('aria-colcount', String(game.cols));
  el.board.innerHTML = '';
  cellEls = new Array(game.totalCells);

  const frag = document.createDocumentFragment();
  for (let r = 0; r < game.rows; r++) {
    const rowEl = document.createElement('div');
    rowEl.className = 'board-row';
    rowEl.setAttribute('role', 'row');
    for (let c = 0; c < game.cols; c++) {
      const index = r * game.cols + c;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cell';
      btn.dataset.index = String(index);
      btn.dataset.r = String(r);
      btn.dataset.c = String(c);
      btn.setAttribute('role', 'gridcell');
      btn.tabIndex = r === focusPos.r && c === focusPos.c ? 0 : -1;
      cellEls[index] = btn;
      rowEl.appendChild(btn);
    }
    frag.appendChild(rowEl);
  }
  el.board.appendChild(frag);
  fitBoard();
  updateAllCells(true);
}

/** 根据容器宽度动态计算格子尺寸：尽量铺满，太窄时保底 16px 并允许横向滚动 */
function fitBoard() {
  const style = getComputedStyle(el.boardWrap);
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const avail = el.boardWrap.clientWidth - padding;
  const raw = Math.floor((avail - CELL_GAP * (game.cols - 1)) / game.cols);
  const size = Math.max(MIN_CELL, Math.min(MAX_CELL, Number.isFinite(raw) ? raw : MAX_CELL));
  el.board.style.setProperty('--cell-size', `${size}px`);
  el.board.style.setProperty('--cell-gap', `${CELL_GAP}px`);
}

function updateCell(index) {
  const cellEl = cellEls[index];
  if (!cellEl) return;
  const r = Math.floor(index / game.cols);
  const c = index % game.cols;
  const revealed = game.revealed[index] === 1;
  const flagged = game.flagged[index] === 1;
  const mine = game.mine[index] === 1;
  const lost = game.status === STATUS.LOST;
  const n = game.adjacent[index];

  let text = '';
  let classes = 'cell';

  if (revealed) {
    classes += ' revealed';
    if (mine) {
      classes += ' mine';
      if (index === game.explodedIndex) classes += ' exploded';
      text = '💣';
    } else if (n > 0) {
      text = String(n);
    }
  } else if (lost && mine && !flagged) {
    classes += ' revealed mine';
    text = '💣';
  } else if (lost && flagged && !mine) {
    classes += ' revealed wrong';
    text = '❌';
  } else if (flagged) {
    classes += ' flagged';
    text = '🚩';
  }

  cellEl.className = classes;
  if (revealed && !mine && n > 0) cellEl.dataset.n = String(n);
  else delete cellEl.dataset.n;
  cellEl.textContent = text;

  let label;
  if (revealed && mine) label = `第 ${r + 1} 行第 ${c + 1} 列，踩中的地雷`;
  else if (lost && mine) label = `第 ${r + 1} 行第 ${c + 1} 列，地雷`;
  else if (revealed) label = `第 ${r + 1} 行第 ${c + 1} 列，${n > 0 ? `周围 ${n} 个雷` : '空白'}`;
  else if (lost && flagged && !mine) label = `第 ${r + 1} 行第 ${c + 1} 列，错误的旗子`;
  else if (flagged) label = `第 ${r + 1} 行第 ${c + 1} 列，已插旗`;
  else label = `第 ${r + 1} 行第 ${c + 1} 列，未翻开`;
  cellEl.setAttribute('aria-label', label);
  cellEl.tabIndex = r === focusPos.r && c === focusPos.c ? 0 : -1;
}

function updateAllCells(instant = false) {
  if (instant) el.board.classList.add('instant');
  for (let i = 0; i < game.totalCells; i++) updateCell(i);
  if (instant) {
    requestAnimationFrame(() => el.board.classList.remove('instant'));
  }
}

function updateHud() {
  el.mineCount.textContent = formatCounter(game.minesLeft);
  el.mineCount.setAttribute('aria-label', `剩余雷数 ${game.minesLeft}`);
  el.faceBtn.textContent =
    game.status === STATUS.WON ? '😎' : game.status === STATUS.LOST ? '😵' : '🙂';
}

/* ---------- 计时器 ---------- */
function elapsedSeconds() {
  if (!timerRunning) return finalSeconds;
  return Math.min(999, Math.floor((performance.now() - timerStart) / 1000));
}

function renderTimer() {
  const secs = elapsedSeconds();
  el.timer.textContent = String(Math.min(999, secs)).padStart(3, '0');
  el.timer.setAttribute('aria-label', `用时 ${secs} 秒`);
}

function resetTimer() {
  if (timerHandle !== null) clearInterval(timerHandle);
  timerHandle = null;
  timerRunning = false;
  timerStart = 0;
  finalSeconds = 0;
  el.timer.textContent = '000';
  el.timer.setAttribute('aria-label', '用时 0 秒');
}

function startTimer() {
  if (timerRunning) return;
  timerRunning = true;
  timerStart = performance.now();
  timerHandle = setInterval(renderTimer, 200);
  renderTimer();
}

function stopTimer() {
  if (!timerRunning) return;
  finalSeconds = elapsedSeconds();
  timerRunning = false;
  if (timerHandle !== null) clearInterval(timerHandle);
  timerHandle = null;
  renderTimer();
}

/* ---------- 成绩统计（只写本地存储） ---------- */
function recordPlay() {
  if (playRecorded) return;
  playRecorded = true;
  const stats = appState.stats[difficultyId];
  if (stats) {
    stats.played += 1;
    saveState(appState);
  }
}

function recordWin(seconds) {
  const stats = appState.stats[difficultyId];
  const outcome = { isNewRecord: false, best: null };
  if (!stats) return outcome;
  stats.won += 1;
  if (stats.bestTime == null || seconds < stats.bestTime) {
    stats.bestTime = seconds;
    outcome.isNewRecord = true;
  }
  outcome.best = stats.bestTime;
  saveState(appState);
  updateBestLabels();
  return outcome;
}

/* ---------- 开局 ---------- */
function startNewGame({ focusBoard = false } = {}) {
  game = createGame(difficultyId);
  playRecorded = false;
  focusPos = { r: 0, c: 0 };
  suppressClickUntil = 0;
  clearTouchPress();
  resetTimer();
  if (el.resultDialog.open) el.resultDialog.close();
  buildBoard();
  updateHud();
  renderTimer();
  if (focusBoard && cellEls[0]) cellEls[0].focus({ preventScroll: true });
}

/* ---------- 结果弹窗 ---------- */
function showResultDialog({ won, seconds, isNewRecord = false, best = null }) {
  if (!el.resultDialog) return;
  if (won) {
    el.resultEmoji.textContent = '🎉';
    el.resultTitle.textContent = '恭喜通关！';
    let extra = '';
    if (isNewRecord) extra = ' · 🏆 新纪录！';
    else if (best != null) extra = ` · 最佳 ${best} 秒`;
    el.resultMessage.textContent = `用时 ${formatSeconds(seconds)}${extra}`;
  } else {
    el.resultEmoji.textContent = '💥';
    el.resultTitle.textContent = '踩到地雷了';
    el.resultMessage.textContent = `本局用时 ${formatSeconds(seconds)}，再试一次吧！`;
  }
  if (el.resultDialog.open) el.resultDialog.close();
  el.resultDialog.showModal();
}

function finishGame(outcome) {
  stopTimer();
  updateAllCells(true);
  updateHud();
  if (outcome === 'won') {
    play('win');
    const seconds = finalSeconds;
    const record = recordWin(seconds);
    showResultDialog({ won: true, seconds, isNewRecord: record.isNewRecord, best: record.best });
  } else {
    play('explode');
    showResultDialog({ won: false, seconds: finalSeconds });
  }
}

/* ---------- 玩家操作 ---------- */
function revealIndex(index) {
  if (game.isOver) return;
  const wasReady = game.status === STATUS.READY;
  const r = Math.floor(index / game.cols);
  const c = index % game.cols;
  const action = game.reveal(r, c);
  if (!action.ok) return;

  if (wasReady && game.status !== STATUS.READY) {
    recordPlay();
    startTimer();
  }
  if (action.hitMine) {
    finishGame('lost');
    return;
  }
  for (const i of action.revealed) updateCell(i);
  if (game.status === STATUS.WON) {
    finishGame('won');
    return;
  }
  play(action.revealed.length > 1 ? 'revealMany' : 'reveal');
  updateHud();
}

function flagIndex(index) {
  if (game.isOver) return;
  const r = Math.floor(index / game.cols);
  const c = index % game.cols;
  const action = game.toggleFlag(r, c);
  if (!action.ok) return;
  updateCell(index);
  play(action.flagged ? 'flag' : 'unflag');
  updateHud();
}

function chordIndex(index) {
  if (game.isOver) return;
  const r = Math.floor(index / game.cols);
  const c = index % game.cols;
  const action = game.chord(r, c);
  if (!action.ok) return;
  if (action.hitMine) {
    finishGame('lost');
    return;
  }
  for (const i of action.revealed) updateCell(i);
  if (game.status === STATUS.WON) {
    finishGame('won');
    return;
  }
  if (action.revealed.length > 0) {
    play(action.revealed.length > 1 ? 'revealMany' : 'reveal');
  }
  updateHud();
}

/* ---------- 棋盘交互：鼠标 / 触屏 ---------- */
function clearTouchPress() {
  if (touchPress) {
    clearTimeout(touchPress.timer);
    touchPress = null;
  }
}

el.board.addEventListener('click', (event) => {
  if (performance.now() < suppressClickUntil) return; // 长按插旗后吞掉同一次点击
  const index = indexFromEvent(event);
  if (index < 0) return;
  if (flagMode) flagIndex(index);
  else revealIndex(index);
});

el.board.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  if (lastPointerType === 'touch') return; // 触屏长按由 pointer 事件处理，避免重复切换
  const index = indexFromEvent(event);
  if (index >= 0) flagIndex(index);
});

el.board.addEventListener('auxclick', (event) => {
  if (event.button !== 1) return; // 中键：快捷展开
  const index = indexFromEvent(event);
  if (index >= 0) chordIndex(index);
});

el.board.addEventListener('dblclick', (event) => {
  if (flagMode) return;
  const index = indexFromEvent(event);
  if (index >= 0) chordIndex(index);
});

el.board.addEventListener('pointerdown', (event) => {
  lastPointerType = event.pointerType || 'mouse';
  if (event.pointerType !== 'touch' || event.button !== 0) return;
  const index = indexFromEvent(event);
  if (index < 0) return;
  clearTouchPress();
  const press = {
    index,
    x: event.clientX,
    y: event.clientY,
    timer: null,
  };
  press.timer = setTimeout(() => {
    touchPress = null;
    flagIndex(index);
    suppressClickUntil = performance.now() + 600;
  }, LONG_PRESS_MS);
  touchPress = press;
});

el.board.addEventListener('pointermove', (event) => {
  if (!touchPress) return;
  const moved =
    Math.abs(event.clientX - touchPress.x) > 10 || Math.abs(event.clientY - touchPress.y) > 10;
  if (moved) clearTouchPress();
});

el.board.addEventListener('pointerup', clearTouchPress);
el.board.addEventListener('pointercancel', clearTouchPress);
el.board.addEventListener('pointerleave', clearTouchPress);

/* ---------- 棋盘交互：键盘 ---------- */
function updateRovingTabindex() {
  const activeIndex = game.index(focusPos.r, focusPos.c);
  for (let i = 0; i < cellEls.length; i++) {
    if (cellEls[i]) cellEls[i].tabIndex = i === activeIndex ? 0 : -1;
  }
}

function focusCell(r, c) {
  focusPos = { r, c };
  updateRovingTabindex();
  const target = cellEls[game.index(r, c)];
  if (target) target.focus();
}

el.board.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const cell = event.target && event.target.closest ? event.target.closest('.cell') : null;
  if (!cell) return;
  const r = Number(cell.dataset.r);
  const c = Number(cell.dataset.c);
  let nr = r;
  let nc = c;

  switch (event.key) {
    case 'ArrowUp':
      nr = Math.max(0, r - 1);
      break;
    case 'ArrowDown':
      nr = Math.min(game.rows - 1, r + 1);
      break;
    case 'ArrowLeft':
      nc = Math.max(0, c - 1);
      break;
    case 'ArrowRight':
      nc = Math.min(game.cols - 1, c + 1);
      break;
    case 'Home':
      nc = 0;
      break;
    case 'End':
      nc = game.cols - 1;
      break;
    case 'f':
    case 'F':
      event.preventDefault();
      flagIndex(game.index(r, c));
      return;
    case 'c':
    case 'C':
      event.preventDefault();
      chordIndex(game.index(r, c));
      return;
    case 'r':
    case 'R':
      event.preventDefault();
      startNewGame({ focusBoard: true });
      return;
    default:
      return; // Enter / 空格交给按钮原生 click 行为
  }
  event.preventDefault();
  focusCell(nr, nc);
});

el.board.addEventListener('focusin', (event) => {
  const cell = event.target && event.target.closest ? event.target.closest('.cell') : null;
  if (!cell) return;
  const index = Number(cell.dataset.index);
  focusPos = { r: Math.floor(index / game.cols), c: index % game.cols };
  updateRovingTabindex();
});

/* ---------- 弹窗与按钮 ---------- */
function openHelp() {
  if (el.helpDialog && !el.helpDialog.open) el.helpDialog.showModal();
}

function closeHelp() {
  if (el.helpDialog && el.helpDialog.open) el.helpDialog.close();
}

el.helpBtn.addEventListener('click', openHelp);
el.footerHelpBtn.addEventListener('click', openHelp);
el.helpClose.addEventListener('click', closeHelp);

el.resultClose.addEventListener('click', () => {
  if (el.resultDialog.open) el.resultDialog.close();
});

el.resultPlayAgain.addEventListener('click', () => {
  startNewGame({ focusBoard: true });
});

// 点击遮罩关闭弹窗
for (const dialog of [el.resultDialog, el.helpDialog]) {
  if (!dialog) continue;
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

el.faceBtn.addEventListener('click', () => startNewGame());
el.themeBtn.addEventListener('click', toggleTheme);
el.soundBtn.addEventListener('click', toggleSound);
el.flagModeBtn.addEventListener('click', () => setFlagMode(!flagMode));

/* ---------- 窗口尺寸 / 系统偏好变化 ---------- */
let resizeFrame = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(fitBoard);
});

if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => fitBoard()).observe(el.boardWrap);
}

if (window.matchMedia) {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  if (darkQuery.addEventListener) {
    darkQuery.addEventListener('change', () => {
      if (!appState.settings.theme) applyTheme(systemTheme());
    });
  }
}

/* ---------- PWA：安装引导与 Service Worker ---------- */
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  el.installBtn.hidden = false;
});

el.installBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  try {
    await deferredInstallPrompt.userChoice;
  } catch {
    /* 用户取消或浏览器不支持时忽略 */
  }
  deferredInstallPrompt = null;
  el.installBtn.hidden = true;
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  el.installBtn.hidden = true;
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service Worker 注册失败：', error);
    });
  });
}

/* ---------- 启动 ---------- */
function init() {
  applyTheme(resolveTheme());
  updateSoundButton();
  buildDifficultyButtons();
  setFlagMode(false);
  startNewGame();
}

init();
