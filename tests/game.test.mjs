import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MinesweeperGame,
  STATUS,
  DIFFICULTY_PRESETS,
  DIFFICULTY_ORDER,
  validateConfig,
} from '../src/game.js';

/** 可复现的伪随机数生成器（mulberry32），让测试结果确定 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function newGame(rows, cols, mines, seed = 12345) {
  return new MinesweeperGame({ rows, cols, mines, rng: mulberry32(seed) });
}

/** 独立于引擎实现的邻居计算，用来交叉验证引擎的边界处理 */
function neighborsOf(game, index) {
  const r = Math.floor(index / game.cols);
  const c = index % game.cols;
  const list = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < game.rows && nc >= 0 && nc < game.cols) {
        list.push(nr * game.cols + nc);
      }
    }
  }
  return list;
}

function rc(game, index) {
  return [Math.floor(index / game.cols), index % game.cols];
}

function mineCount(game) {
  return game.mine.reduce((sum, v) => sum + v, 0);
}

test('validateConfig 拒绝非法配置', () => {
  assert.throws(() => validateConfig(9.5, 9, 10), TypeError);
  assert.throws(() => validateConfig(9, 9, 1.5), TypeError);
  assert.throws(() => validateConfig(0, 9, 0), RangeError);
  assert.throws(() => validateConfig(9, 9, -1), RangeError);
  assert.throws(() => validateConfig(9, 9, 81), RangeError); // 至少保留一个安全格
  assert.doesNotThrow(() => validateConfig(9, 9, 10));
  assert.doesNotThrow(() => validateConfig(9, 9, 80));
});

test('构造函数拒绝非法 rng', () => {
  assert.throws(() => new MinesweeperGame({ rows: 9, cols: 9, mines: 10, rng: 'nope' }), TypeError);
});

test('初始状态为 READY，地雷尚未布置', () => {
  const game = newGame(9, 9, 10);
  assert.equal(game.status, STATUS.READY);
  assert.equal(game.minesPlaced, false);
  assert.equal(game.minesLeft, 10);
  assert.equal(game.safeCellCount, 71);
  assert.equal(game.totalCells, 81);
  assert.equal(game.isOver, false);
  assert.equal(game.flagCount, 0);
  const snap = game.snapshot();
  assert.equal(mineCount(game), 0);
  assert.equal(snap.revealed.reduce((a, b) => a + b, 0), 0);
  assert.equal(snap.flagged.reduce((a, b) => a + b, 0), 0);
});

test('index / inBounds / cellAt 坐标换算正确', () => {
  const game = newGame(9, 9, 10);
  assert.equal(game.index(2, 3), 21);
  assert.equal(game.inBounds(0, 0), true);
  assert.equal(game.inBounds(8, 8), true);
  assert.equal(game.inBounds(-1, 0), false);
  assert.equal(game.inBounds(9, 0), false);
  assert.equal(game.inBounds(0, 9), false);
  assert.equal(game.inBounds(1.5, 1), false);
  const cell = game.cellAt(0, 0);
  assert.equal(cell.index, 0);
  assert.equal(cell.revealed, false);
  assert.equal(cell.flagged, false);
  assert.equal(game.cellAt(99, 99), null);
});

test('任意首击都安全：点击格及其 8 邻域没有地雷', () => {
  const rows = 5;
  const cols = 5;
  const mines = 5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const game = newGame(rows, cols, mines, r * 100 + c);
      const result = game.reveal(r, c);
      assert.equal(result.ok, true, `(${r},${c}) 首击应成功`);
      assert.equal(result.hitMine, false, `(${r},${c}) 首击不应踩雷`);
      assert.notEqual(game.status, STATUS.READY);

      const safeZone = [game.index(r, c), ...neighborsOf(game, game.index(r, c))];
      for (const i of safeZone) {
        assert.equal(game.mine[i], 0, `(${r},${c}) 的安全区内不应有雷`);
      }
      assert.equal(mineCount(game), mines, '地雷总数必须恰好等于配置值');
    }
  }
});

test('雷太多、3x3 安全区放不下时，至少保证首击格安全', () => {
  const game = newGame(3, 3, 8, 7);
  const result = game.reveal(1, 1);
  assert.equal(result.ok, true);
  assert.equal(result.hitMine, false);
  assert.equal(game.mine[game.index(1, 1)], 0);
  assert.equal(mineCount(game), 8);
  assert.equal(game.adjacent[game.index(1, 1)], 8);
});

test('相邻地雷数与逐格暴力统计一致（覆盖边、角、内部）', () => {
  const game = newGame(9, 9, 10, 42);
  game.reveal(4, 4);
  for (let i = 0; i < game.totalCells; i++) {
    if (game.mine[i]) continue;
    const expected = neighborsOf(game, i).reduce((sum, j) => sum + game.mine[j], 0);
    assert.equal(game.adjacent[i], expected, `格子 ${i} 的相邻雷数错误`);
  }
});

test('相同种子的两局地雷分布一致，不同种子不同', () => {
  const a = newGame(9, 9, 10, 2024);
  a.reveal(0, 0);
  const b = newGame(9, 9, 10, 2024);
  b.reveal(0, 0);
  const c = newGame(9, 9, 10, 2025);
  c.reveal(0, 0);
  assert.deepEqual(a.snapshot().mine, b.snapshot().mine);
  assert.notDeepEqual(a.snapshot().mine, c.snapshot().mine);
});

test('三档难度预设数值正确', () => {
  assert.deepEqual({ ...DIFFICULTY_PRESETS.beginner }, { id: 'beginner', label: '初级', rows: 9, cols: 9, mines: 10 });
  assert.deepEqual({ ...DIFFICULTY_PRESETS.intermediate }, { id: 'intermediate', label: '中级', rows: 16, cols: 16, mines: 40 });
  assert.deepEqual({ ...DIFFICULTY_PRESETS.expert }, { id: 'expert', label: '高级', rows: 16, cols: 30, mines: 99 });
  assert.deepEqual([...DIFFICULTY_ORDER], ['beginner', 'intermediate', 'expert']);
});

/** 与引擎无关的期望值：0 雷连通块（8 邻域）及其所有安全邻格 */
function expectedFloodSet(game, startIndex) {
  const zeroCells = new Set([startIndex]);
  const stack = [startIndex];
  while (stack.length > 0) {
    const i = stack.pop();
    for (const j of neighborsOf(game, i)) {
      if (game.mine[j] === 0 && game.adjacent[j] === 0 && !zeroCells.has(j)) {
        zeroCells.add(j);
        stack.push(j);
      }
    }
  }
  const expected = new Set(zeroCells);
  for (const i of zeroCells) {
    for (const j of neighborsOf(game, i)) {
      if (game.mine[j] === 0) expected.add(j);
    }
  }
  return expected;
}

test('翻开 0 雷格会泛洪展开整片空白区与边界数字格', () => {
  let checked = false;
  for (let seed = 1; seed <= 60 && !checked; seed++) {
    const game = newGame(9, 9, 10, seed);
    game.reveal(0, 0); // 先翻一格完成布雷

    for (let start = 0; start < game.totalCells && !checked; start++) {
      const snap = game.snapshot();
      if (snap.mine[start] === 1 || snap.adjacent[start] !== 0 || snap.revealed[start] === 1) continue;
      const expected = expectedFloodSet(game, start);
      // 选与已翻开区域完全不重叠的空白区，期望值就是“整块 0 区和它的数字边界”
      if ([...expected].some((i) => snap.revealed[i] === 1)) continue;

      const before = game.revealedCount;
      const [r, c] = rc(game, start);
      const result = game.reveal(r, c);
      assert.equal(result.ok, true);
      assert.equal(result.hitMine, false);
      assert.deepEqual(new Set(result.revealed), expected, '泛洪结果应与期望的 0 雷连通块一致');
      assert.equal(game.revealedCount, before + result.revealed.length);
      for (const i of result.revealed) {
        assert.equal(game.revealed[i], 1);
        assert.equal(game.mine[i], 0, '泛洪绝不应翻开地雷');
      }
      checked = true;
    }
  }
  assert.equal(checked, true, '应能找到可用于验证泛洪的 0 雷格');
});

test('插旗与取消插旗：状态与计数器同步，已翻开格不可插旗', () => {
  const game = newGame(9, 9, 10, 5);

  let res = game.toggleFlag(2, 2);
  assert.equal(res.ok, true);
  assert.equal(res.flagged, true);
  assert.equal(game.flagCount, 1);
  assert.equal(game.minesLeft, 9);
  assert.equal(game.minesPlaced, false, 'READY 状态插旗不应触发布雷');
  assert.equal(game.status, STATUS.READY);

  const blocked = game.reveal(2, 2);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'flagged');

  res = game.toggleFlag(2, 2);
  assert.equal(res.flagged, false);
  assert.equal(game.flagCount, 0);
  assert.equal(game.minesLeft, 10);

  res = game.toggleFlag(9, 9);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'out-of-bounds');

  // 允许“多插旗”，剩余雷数可以为负；READY 状态插旗不布雷
  for (let c = 0; c < 9; c++) assert.equal(game.toggleFlag(0, c).ok, true);
  for (let c = 0; c < 3; c++) assert.equal(game.toggleFlag(1, c).ok, true);
  assert.equal(game.flagCount, 12);
  assert.equal(game.minesLeft, -2);
  assert.equal(game.minesPlaced, false);
  assert.equal(game.status, STATUS.READY);

  const firstReveal = game.reveal(4, 4);
  assert.equal(firstReveal.ok, true);
  assert.equal(game.status, STATUS.PLAYING);
  assert.equal(game.minesPlaced, true);

  res = game.toggleFlag(4, 4);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'revealed');
});

test('翻开所有安全格即获胜，结束后所有操作无效', () => {
  const game = newGame(9, 9, 10, 11);
  game.reveal(0, 0);
  assert.equal(game.status, STATUS.PLAYING);

  let guard = 0;
  while (game.status !== STATUS.WON) {
    guard += 1;
    assert.ok(guard <= game.safeCellCount, '循环次数异常，可能未正确计胜');
    const snap = game.snapshot();
    const i = snap.revealed.findIndex((v, idx) => v === 0 && snap.mine[idx] === 0);
    assert.notEqual(i, -1, '应仍存在未翻开的安全格');
    const [r, c] = rc(game, i);
    const res = game.reveal(r, c);
    assert.equal(res.ok, true);
    assert.equal(res.hitMine, false);
  }

  assert.equal(game.status, STATUS.WON);
  assert.equal(game.revealedCount, game.safeCellCount);
  assert.equal(game.isOver, true);

  const afterReveal = game.reveal(0, 0);
  assert.equal(afterReveal.ok, false);
  assert.equal(afterReveal.reason, 'game-over');
  const afterFlag = game.toggleFlag(0, 0);
  assert.equal(afterFlag.ok, false);
  assert.equal(afterFlag.reason, 'game-over');
  const afterChord = game.chord(0, 0);
  assert.equal(afterChord.ok, false);
  assert.equal(afterChord.reason, 'game-over');
});

test('踩中地雷失败：记录爆炸位置与错误旗子', () => {
  const game = newGame(9, 9, 10, 3);
  game.reveal(4, 4); // 先翻一格完成布雷
  const snap = game.snapshot();
  const mineIndex = snap.mine.findIndex((v) => v === 1);
  const safeIndex = snap.mine.findIndex((v, idx) => v === 0 && snap.revealed[idx] === 0);
  assert.notEqual(mineIndex, -1);
  assert.notEqual(safeIndex, -1);
  const [mr, mc] = rc(game, mineIndex);
  const [sr, sc] = rc(game, safeIndex);

  assert.equal(game.toggleFlag(sr, sc).flagged, true, '在安全格插错旗');
  assert.equal(game.toggleFlag(mr, mc).flagged, true, '在地雷上插对旗');
  assert.equal(game.flagCount, 2);

  const flaggedMine = game.reveal(mr, mc);
  assert.equal(flaggedMine.ok, false);
  assert.equal(flaggedMine.reason, 'flagged');

  assert.equal(game.toggleFlag(mr, mc).flagged, false);
  const res = game.reveal(mr, mc);
  assert.equal(res.ok, true);
  assert.equal(res.hitMine, true);
  assert.equal(res.status, STATUS.LOST);
  assert.equal(game.status, STATUS.LOST);
  assert.equal(game.explodedIndex, mineIndex);
  assert.deepEqual(game.wrongFlags, [safeIndex]);
  assert.equal(game.isOver, true);

  const after = game.reveal(sr, sc);
  assert.equal(after.ok, false);
  assert.equal(after.reason, 'game-over');
});

/** 找到一个已翻开的数字格：其邻居里的雷全部未翻开，且还存在未翻开的安全邻格 */
function findChordTarget(game, requiredAdjacent = null) {
  for (let i = 0; i < game.totalCells; i++) {
    if (game.revealed[i] !== 1) continue;
    const needed = game.adjacent[i];
    if (needed === 0) continue;
    if (requiredAdjacent != null && needed !== requiredAdjacent) continue;
    const nbrs = neighborsOf(game, i);
    const mineNeighbors = nbrs.filter((j) => game.mine[j] === 1 && game.revealed[j] === 0);
    const hiddenSafe = nbrs.filter((j) => game.mine[j] === 0 && game.revealed[j] === 0 && game.flagged[j] === 0);
    if (mineNeighbors.length === needed && hiddenSafe.length > 0) {
      return { target: i, mineNeighbors, hiddenSafe };
    }
  }
  return null;
}

/** 反复换种子直到出现可测的快捷展开局面 */
function setupChordScenario(requiredAdjacent = null) {
  for (let seed = 1; seed <= 400; seed++) {
    const game = newGame(9, 9, 10, seed);
    game.reveal(4, 4);
    const info = findChordTarget(game, requiredAdjacent);
    if (info) return { game, ...info };
  }
  throw new Error('未能构造出快捷展开测试局面');
}

test('快捷展开：旗子数正确时翻开周围安全邻格', () => {
  const { game, target, mineNeighbors, hiddenSafe } = setupChordScenario();

  // 还没插够旗：快捷展开应被拒绝
  const [tr, tc] = rc(game, target);
  const mismatch = game.chord(tr, tc);
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.reason, 'flags-mismatch');

  for (const j of mineNeighbors) {
    const [r, c] = rc(game, j);
    assert.equal(game.toggleFlag(r, c).flagged, true);
  }

  const res = game.chord(tr, tc);
  assert.equal(res.ok, true);
  assert.equal(res.hitMine, false);
  assert.notEqual(game.status, STATUS.LOST);
  assert.ok(res.revealed.length > 0, '快捷展开应至少翻开一个格子');
  for (const j of hiddenSafe) {
    assert.equal(game.revealed[j], 1, `安全邻格 ${j} 应被翻开`);
  }
  for (const j of res.revealed) {
    assert.equal(game.mine[j], 0, '快捷展开不应翻开地雷');
  }
  // 旗子保持不动
  for (const j of mineNeighbors) {
    assert.equal(game.flagged[j], 1);
  }
});

test('快捷展开：旗子插错时会踩雷', () => {
  const { game, target, mineNeighbors, hiddenSafe } = setupChordScenario(1);
  const wrongSafe = hiddenSafe[0];
  const [wr, wc] = rc(game, wrongSafe);
  assert.equal(game.toggleFlag(wr, wc).flagged, true, '把唯一的旗子插到安全格上');

  const [tr, tc] = rc(game, target);
  const res = game.chord(tr, tc);
  assert.equal(res.ok, true);
  assert.equal(res.hitMine, true);
  assert.equal(game.status, STATUS.LOST);
  assert.ok(mineNeighbors.includes(game.explodedIndex), '爆炸位置应是未标出的那颗雷');
  assert.deepEqual(game.wrongFlags, [wrongSafe]);
});

test('chord 前置条件：未翻开 / 空白格 / 越界', () => {
  const game = newGame(9, 9, 10, 5);
  assert.equal(game.chord(0, 0).reason, 'not-revealed');
  assert.equal(game.chord(-1, 0).reason, 'out-of-bounds');

  game.reveal(4, 4);
  const snap = game.snapshot();
  const zeroIndex = snap.revealed.findIndex((v, i) => v === 1 && snap.adjacent[i] === 0);
  assert.notEqual(zeroIndex, -1, '首击附近应至少有一个已翻开的空白格');
  const [zr, zc] = rc(game, zeroIndex);
  assert.equal(game.chord(zr, zc).reason, 'no-number');
});

test('reset 后回到全新状态', () => {
  const game = newGame(9, 9, 10, 8);
  game.reveal(4, 4);
  game.toggleFlag(0, 0);
  assert.ok(game.minesPlaced);

  game.reset();
  assert.equal(game.status, STATUS.READY);
  assert.equal(game.minesPlaced, false);
  assert.equal(game.revealedCount, 0);
  assert.equal(game.flagCount, 0);
  assert.equal(game.minesLeft, 10);
  assert.equal(game.explodedIndex, -1);
  assert.deepEqual(game.wrongFlags, []);
  assert.equal(mineCount(game), 0);
});

test('高级难度：可以翻开全部安全格并获胜', () => {
  const preset = DIFFICULTY_PRESETS.expert;
  const game = newGame(preset.rows, preset.cols, preset.mines, 99);
  game.reveal(8, 15);

  let guard = 0;
  while (game.status !== STATUS.WON) {
    guard += 1;
    assert.ok(guard <= game.safeCellCount, '高级难度翻格循环异常');
    const snap = game.snapshot();
    const i = snap.revealed.findIndex((v, idx) => v === 0 && snap.mine[idx] === 0);
    assert.notEqual(i, -1);
    const [r, c] = rc(game, i);
    const res = game.reveal(r, c);
    assert.equal(res.hitMine, false);
  }

  assert.equal(game.status, STATUS.WON);
  assert.equal(game.revealedCount, preset.rows * preset.cols - preset.mines);
  assert.equal(mineCount(game), preset.mines);
});
