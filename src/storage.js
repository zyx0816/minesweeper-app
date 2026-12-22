/**
 * 本地存储封装：主题、音效、上次难度、各难度最佳成绩都只保存在用户浏览器里，
 * 不联网、不上传、无 Cookie、无追踪。
 */
import { DIFFICULTY_ORDER } from './game.js';

export const STORAGE_KEY = 'minesweeper-app:v1';

function emptyStatsEntry() {
  return { played: 0, won: 0, bestTime: null };
}

/** 默认状态（注意每次调用都返回全新对象，避免共享引用被改脏） */
export function createDefaultState() {
  const stats = {};
  for (const id of DIFFICULTY_ORDER) stats[id] = emptyStatsEntry();
  return {
    settings: {
      theme: null, // null = 跟随系统；'light' | 'dark'
      sound: true,
      lastDifficulty: 'beginner',
    },
    stats,
  };
}

function sanitizeStatsEntry(raw) {
  const entry = emptyStatsEntry();
  if (!raw || typeof raw !== 'object') return entry;
  if (Number.isFinite(raw.played) && raw.played >= 0) entry.played = Math.floor(raw.played);
  if (Number.isFinite(raw.won) && raw.won >= 0) entry.won = Math.floor(raw.won);
  if (Number.isFinite(raw.bestTime) && raw.bestTime >= 0) entry.bestTime = Math.floor(raw.bestTime);
  return entry;
}

/** 把任意来源（可能被用户手改坏）的数据清洗成合法状态 */
export function sanitizeState(raw) {
  const state = createDefaultState();
  if (!raw || typeof raw !== 'object') return state;

  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  if (settings.theme === 'light' || settings.theme === 'dark') state.settings.theme = settings.theme;
  if (typeof settings.sound === 'boolean') state.settings.sound = settings.sound;
  if (DIFFICULTY_ORDER.includes(settings.lastDifficulty)) {
    state.settings.lastDifficulty = settings.lastDifficulty;
  }

  const stats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  for (const id of DIFFICULTY_ORDER) {
    state.stats[id] = sanitizeStatsEntry(stats[id]);
  }
  return state;
}

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // 浏览器禁用存储时也不让游戏崩掉
  }
}

/** 读取状态；存储不可用或内容损坏时回退到默认值 */
export function loadState(storage = defaultStorage()) {
  if (!storage) return createDefaultState();
  try {
    const text = storage.getItem(STORAGE_KEY);
    if (!text) return createDefaultState();
    return sanitizeState(JSON.parse(text));
  } catch {
    return createDefaultState();
  }
}

/** 写入状态；失败（如隐私模式配额为 0）只返回 false，不抛异常 */
export function saveState(state, storage = defaultStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
