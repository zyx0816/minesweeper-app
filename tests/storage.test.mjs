import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  createDefaultState,
  sanitizeState,
  loadState,
  saveState,
} from '../src/storage.js';

/** 内存版 localStorage 替身（Node 环境没有 localStorage） */
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(map);
    },
  };
}

test('createDefaultState 每次返回全新对象', () => {
  const a = createDefaultState();
  const b = createDefaultState();
  assert.deepEqual(a, {
    settings: { theme: null, sound: true, lastDifficulty: 'beginner' },
    stats: {
      beginner: { played: 0, won: 0, bestTime: null },
      intermediate: { played: 0, won: 0, bestTime: null },
      expert: { played: 0, won: 0, bestTime: null },
    },
  });
  a.settings.sound = false;
  a.stats.beginner.won = 5;
  assert.equal(b.settings.sound, true);
  assert.equal(b.stats.beginner.won, 0);
});

test('saveState / loadState 往返一致', () => {
  const storage = fakeStorage();
  const state = createDefaultState();
  state.settings.theme = 'dark';
  state.settings.sound = false;
  state.settings.lastDifficulty = 'expert';
  state.stats.intermediate = { played: 7, won: 3, bestTime: 45 };

  assert.equal(saveState(state, storage), true);
  assert.ok(storage.getItem(STORAGE_KEY));
  const loaded = loadState(storage);
  assert.deepEqual(loaded, state);
});

test('loadState：无数据 / 损坏 JSON / 存储不可用时回退默认值', () => {
  assert.deepEqual(loadState(fakeStorage()), createDefaultState());
  assert.deepEqual(loadState(fakeStorage({ [STORAGE_KEY]: '{broken json' })), createDefaultState());
  assert.deepEqual(loadState(null), createDefaultState());
  assert.deepEqual(loadState(), createDefaultState()); // Node 里没有 localStorage

  const throwing = {
    getItem() {
      throw new Error('denied');
    },
  };
  assert.deepEqual(loadState(throwing), createDefaultState());
});

test('saveState：写入失败时返回 false 而不抛异常', () => {
  const broken = {
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(saveState(createDefaultState(), broken), false);
  assert.equal(saveState(createDefaultState(), null), false);
});

test('sanitizeState 清洗非法字段与数值', () => {
  const cleaned = sanitizeState({
    settings: { theme: 'blue', sound: 'yes', lastDifficulty: 'nightmare' },
    stats: {
      beginner: { played: -5, won: 2.9, bestTime: 'fast' },
      intermediate: { played: 4, won: 4, bestTime: 30.8 },
      expert: 'oops',
    },
  });

  assert.equal(cleaned.settings.theme, null);
  assert.equal(cleaned.settings.sound, true);
  assert.equal(cleaned.settings.lastDifficulty, 'beginner');
  assert.deepEqual(cleaned.stats.beginner, { played: 0, won: 2, bestTime: null });
  assert.deepEqual(cleaned.stats.intermediate, { played: 4, won: 4, bestTime: 30 });
  assert.deepEqual(cleaned.stats.expert, { played: 0, won: 0, bestTime: null });

  assert.deepEqual(sanitizeState(null), createDefaultState());
  assert.deepEqual(sanitizeState('garbage'), createDefaultState());
});
