/**
 * 扫雷核心引擎（纯逻辑，不依赖 DOM / 浏览器 API）。
 *
 * 逻辑移植自 legacy-c/minesweeper（C 语言版）：
 *   InitBoard     → _initState()
 *   MineSet       → _placeMines()（改良：首击安全区 + Fisher-Yates 洗牌）
 *   GetMineCount  → _placeMines() 里统一计算 adjacent
 *   ImproveMine   → _floodReveal()（改良：用显式栈代替递归，大棋盘也不会栈溢出）
 *   FindMine      → reveal() / toggleFlag() / chord()
 *   DisplayBoard  → 交给 UI 层（src/main.js）渲染
 */

export const STATUS = Object.freeze({
  READY: 'ready', // 还没翻开任何格子，地雷尚未布置
  PLAYING: 'playing', // 进行中
  WON: 'won', // 胜利
  LOST: 'lost', // 失败
});

/** 难度预设（经典三档） */
export const DIFFICULTY_PRESETS = Object.freeze({
  beginner: Object.freeze({ id: 'beginner', label: '初级', rows: 9, cols: 9, mines: 10 }),
  intermediate: Object.freeze({ id: 'intermediate', label: '中级', rows: 16, cols: 16, mines: 40 }),
  expert: Object.freeze({ id: 'expert', label: '高级', rows: 16, cols: 30, mines: 99 }),
});

export const DIFFICULTY_ORDER = Object.freeze(['beginner', 'intermediate', 'expert']);

/** 8 邻域偏移：循环里统一使用，天然完成 C 版“加边棋盘”的越界保护 */
const NEIGHBOR_OFFSETS = Object.freeze([
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
]);

/**
 * 校验棋盘配置；非法时抛出 TypeError / RangeError。
 * 至少保留 1 个安全格（mines <= rows * cols - 1），这样首击永远有安全格可点。
 */
export function validateConfig(rows, cols, mines) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || !Number.isInteger(mines)) {
    throw new TypeError('rows、cols、mines 必须是整数');
  }
  if (rows < 1 || cols < 1) {
    throw new RangeError('rows、cols 必须大于等于 1');
  }
  const total = rows * cols;
  if (mines < 0) {
    throw new RangeError('mines 不能为负数');
  }
  if (mines > total - 1) {
    throw new RangeError('地雷数量必须少于格子总数（至少保留一个安全格）');
  }
}

export class MinesweeperGame {
  /**
   * @param {object} options
   * @param {number} options.rows 行数
   * @param {number} options.cols 列数
   * @param {number} options.mines 地雷数
   * @param {() => number} [options.rng] 返回 [0, 1) 随机数的函数，便于测试注入种子
   */
  constructor({ rows, cols, mines, rng = Math.random } = {}) {
    validateConfig(rows, cols, mines);
    if (typeof rng !== 'function') {
      throw new TypeError('rng 必须是返回 [0, 1) 随机数的函数');
    }
    this.rows = rows;
    this.cols = cols;
    this.mines = mines;
    this.rng = rng;
    this._initState();
  }

  /** 清空棋盘，回到 READY 状态（等价 C 版重新 InitBoard 两个数组） */
  _initState() {
    const total = this.rows * this.cols;
    this.mine = new Uint8Array(total); // 1 = 地雷
    this.adjacent = new Uint8Array(total); // 周围 8 格地雷数
    this.revealed = new Uint8Array(total); // 1 = 已翻开
    this.flagged = new Uint8Array(total); // 1 = 已插旗
    this.status = STATUS.READY;
    this.minesPlaced = false;
    this.revealedCount = 0;
    this.flagCount = 0;
    this.explodedIndex = -1; // 踩爆的那颗雷
    this.wrongFlags = []; // 失败时标错的旗子下标
  }

  reset() {
    this._initState();
  }

  /** 行、列 → 一维下标（C 版用 mine[x][y]，这里压平成一维数组） */
  index(r, c) {
    return r * this.cols + c;
  }

  inBounds(r, c) {
    return (
      Number.isInteger(r) &&
      Number.isInteger(c) &&
      r >= 0 &&
      r < this.rows &&
      c >= 0 &&
      c < this.cols
    );
  }

  get totalCells() {
    return this.rows * this.cols;
  }

  /** 安全格总数：翻开这么多格即获胜（等价 C 版 r*c - EASY_COUNT） */
  get safeCellCount() {
    return this.totalCells - this.mines;
  }

  /** 剩余雷数（可能为负：允许“多插旗”） */
  get minesLeft() {
    return this.mines - this.flagCount;
  }

  get isOver() {
    return this.status === STATUS.WON || this.status === STATUS.LOST;
  }

  /** 返回某个下标周围的有效邻居下标列表（替代 C 版加边棋盘） */
  _neighborIndices(i) {
    const r = Math.floor(i / this.cols);
    const c = i % this.cols;
    const result = [];
    for (const [dr, dc] of NEIGHBOR_OFFSETS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < this.rows && nc >= 0 && nc < this.cols) {
        result.push(nr * this.cols + nc);
      }
    }
    return result;
  }

  /** 读取某个格子的状态快照（越界返回 null） */
  cellAt(r, c) {
    if (!this.inBounds(r, c)) return null;
    const i = this.index(r, c);
    return Object.freeze({
      row: r,
      col: c,
      index: i,
      mine: this.mine[i] === 1,
      adjacent: this.adjacent[i],
      revealed: this.revealed[i] === 1,
      flagged: this.flagged[i] === 1,
    });
  }

  /**
   * 布置地雷（只在首次翻开时调用）。
   * 优化 1：首击安全 —— 首次点击的格子及其 8 邻域不布雷（空间不够时才退化为只保护点击格）。
   * 优化 2：部分 Fisher-Yates 洗牌代替 C 版 while+rand 拒绝采样，时间确定且分布均匀。
   * @param {number} safeIndex 首次点击的下标
   */
  _placeMines(safeIndex) {
    const total = this.totalCells;
    const excluded = new Set([safeIndex]);
    for (const j of this._neighborIndices(safeIndex)) excluded.add(j);

    // 安全区太大放不下所有雷时，至少保证首次点击的那一格是安全的
    if (total - excluded.size < this.mines) {
      excluded.clear();
      excluded.add(safeIndex);
    }

    const candidates = [];
    for (let i = 0; i < total; i++) {
      if (!excluded.has(i)) candidates.push(i);
    }

    const count = Math.min(this.mines, candidates.length);
    for (let k = 0; k < count; k++) {
      const span = candidates.length - k;
      const j = k + Math.min(span - 1, Math.floor(this.rng() * span));
      const tmp = candidates[k];
      candidates[k] = candidates[j];
      candidates[j] = tmp;
      this.mine[candidates[k]] = 1;
    }

    // 计算每格周围的地雷数（对应 C 版 GetMineCount）
    for (let i = 0; i < total; i++) {
      if (this.mine[i]) continue;
      let countAdj = 0;
      for (const j of this._neighborIndices(i)) countAdj += this.mine[j];
      this.adjacent[i] = countAdj;
    }

    this.minesPlaced = true;
  }

  /**
   * 泛洪展开（对应 C 版 ImproveMine 递归）：
   * 从 startIndex 开始翻开；遇到周围 0 雷的格子继续向 8 邻域扩散；
   * 遇到数字格则只翻开、不继续扩散。用显式栈避免递归过深。
   * @returns {number[]} 本次新翻开的下标列表
   */
  _floodReveal(startIndex) {
    const opened = [];
    const stack = [startIndex];
    while (stack.length > 0) {
      const i = stack.pop();
      if (this.revealed[i] || this.flagged[i]) continue;
      this.revealed[i] = 1;
      opened.push(i);
      if (this.adjacent[i] !== 0) continue;
      for (const j of this._neighborIndices(i)) {
        if (!this.revealed[j] && !this.flagged[j]) stack.push(j);
      }
    }
    return opened;
  }

  _finishLoss(explodedIndex) {
    this.explodedIndex = explodedIndex;
    this.status = STATUS.LOST;
    this.wrongFlags = [];
    for (let i = 0; i < this.totalCells; i++) {
      if (this.flagged[i] && !this.mine[i]) this.wrongFlags.push(i);
    }
  }

  _checkWin() {
    if (this.status === STATUS.LOST) return;
    if (this.revealedCount >= this.safeCellCount) this.status = STATUS.WON;
  }

  /**
   * 翻开一个格子（对应 C 版 FindMine 中处理一次输入）。
   * @returns {{ok: boolean, reason?: string, revealed: number[], hitMine?: boolean, status: string}}
   */
  reveal(r, c) {
    if (!this.inBounds(r, c)) {
      return { ok: false, reason: 'out-of-bounds', revealed: [], status: this.status };
    }
    const i = this.index(r, c);
    if (this.isOver) {
      return { ok: false, reason: 'game-over', revealed: [], status: this.status };
    }
    if (this.flagged[i]) {
      return { ok: false, reason: 'flagged', revealed: [], status: this.status };
    }
    if (this.revealed[i]) {
      return { ok: false, reason: 'revealed', revealed: [], status: this.status };
    }

    if (!this.minesPlaced) this._placeMines(i);
    if (this.status === STATUS.READY) this.status = STATUS.PLAYING;

    if (this.mine[i]) {
      this.revealed[i] = 1;
      this._finishLoss(i);
      return { ok: true, revealed: [i], hitMine: true, status: this.status };
    }

    const opened = this._floodReveal(i);
    this.revealedCount += opened.length;
    this._checkWin();
    return { ok: true, revealed: opened, hitMine: false, status: this.status };
  }

  /**
   * 插旗 / 取消插旗。已翻开或已结束的格子不可操作；READY 状态允许先插旗（不触发布雷）。
   * @returns {{ok: boolean, reason?: string, flagged?: boolean, status: string}}
   */
  toggleFlag(r, c) {
    if (!this.inBounds(r, c)) {
      return { ok: false, reason: 'out-of-bounds', flagged: false, status: this.status };
    }
    const i = this.index(r, c);
    if (this.isOver) {
      return { ok: false, reason: 'game-over', flagged: this.flagged[i] === 1, status: this.status };
    }
    if (this.revealed[i]) {
      return { ok: false, reason: 'revealed', flagged: false, status: this.status };
    }
    if (this.flagged[i]) {
      this.flagged[i] = 0;
      this.flagCount -= 1;
    } else {
      this.flagged[i] = 1;
      this.flagCount += 1;
    }
    return { ok: true, flagged: this.flagged[i] === 1, status: this.status };
  }

  /**
   * 快捷展开（Chord）：在已翻开的数字格上，若周围旗子数 == 数字，
   * 则翻开周围所有未插旗、未翻开的格子；若有雷没标对就会踩雷。
   * @returns {{ok: boolean, reason?: string, revealed: number[], hitMine?: boolean, status: string}}
   */
  chord(r, c) {
    if (!this.inBounds(r, c)) {
      return { ok: false, reason: 'out-of-bounds', revealed: [], status: this.status };
    }
    const i = this.index(r, c);
    if (this.isOver) {
      return { ok: false, reason: 'game-over', revealed: [], status: this.status };
    }
    if (!this.revealed[i]) {
      return { ok: false, reason: 'not-revealed', revealed: [], status: this.status };
    }
    const needed = this.adjacent[i];
    if (needed <= 0) {
      return { ok: false, reason: 'no-number', revealed: [], status: this.status };
    }

    const neighbors = this._neighborIndices(i);
    let flags = 0;
    for (const j of neighbors) {
      if (this.flagged[j]) flags += 1;
    }
    if (flags !== needed) {
      return { ok: false, reason: 'flags-mismatch', revealed: [], status: this.status };
    }

    const opened = [];
    for (const j of neighbors) {
      if (this.flagged[j] || this.revealed[j]) continue;
      if (this.mine[j]) {
        this.revealed[j] = 1;
        opened.push(j);
        this._finishLoss(j);
        return { ok: true, revealed: opened, hitMine: true, status: this.status };
      }
      const cells = this._floodReveal(j);
      this.revealedCount += cells.length;
      opened.push(...cells);
    }

    this._checkWin();
    return { ok: true, revealed: opened, hitMine: false, status: this.status };
  }

  /** 调试 / 测试用：导出完整状态副本 */
  snapshot() {
    return {
      rows: this.rows,
      cols: this.cols,
      mines: this.mines,
      status: this.status,
      minesPlaced: this.minesPlaced,
      revealedCount: this.revealedCount,
      flagCount: this.flagCount,
      explodedIndex: this.explodedIndex,
      wrongFlags: [...this.wrongFlags],
      mine: Array.from(this.mine),
      adjacent: Array.from(this.adjacent),
      revealed: Array.from(this.revealed),
      flagged: Array.from(this.flagged),
    };
  }
}
