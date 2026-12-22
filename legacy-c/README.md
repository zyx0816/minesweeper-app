# legacy-c —— 原始 C 语言版扫雷（封装来源）

这里完整保留了改造前的 C 语言扫雷源码，作为 Web 版的“源头”和对照参考，不参与 Web 构建。

- `minesweeper/`：原 `cpg/minesweeper` 目录（`game.c` / `game.h` / `test.c`，9×9 / 10 雷）
- `vice_mine/`：原 `minesweeper/vice_mine` 子目录中的另一版实验实现

## 如何编译原版

```powershell
cd legacy-c/minesweeper
gcc -Wall -Wextra game.c test.c -o minesweeper.exe
.\minesweeper.exe
```

（`vice_mine` 版把 `game.c test.c` 换成对应文件即可；它用到了 `<windows.h>` 的 `SetConsoleOutputCP(65001)` 来显示中文。）

## C 函数 → Web 引擎对应关系

| C 版函数 / 概念 | Web 版位置（`src/game.js`） | 优化点 |
| --- | --- | --- |
| `InitBoard` | `MinesweeperGame._initState()` | 一维 `Uint8Array` 代替二维字符数组 |
| `MineSet` | `_placeMines()` | 首击安全区；Fisher-Yates 洗牌，避免 `while` 拒绝采样 |
| 加边棋盘 `mine[x-1][y-1]` | `_neighborIndices()` + `NEIGHBOR_OFFSETS` | 边界检查统一封装 |
| `GetMineCount` | `_placeMines()` 中预计算 `adjacent[]` | 一次预计算，翻开 O(1) |
| `ImproveMine`（递归泛洪） | `_floodReveal()` | 显式栈迭代，大棋盘不会栈溢出 |
| `FindMine`（`scanf` 循环） | `reveal()` / `toggleFlag()` / `chord()` | 纯函数式返回结果，可单测；新增插旗、快捷展开、三档难度 |
| `DisplayBoard` | `src/main.js` 的 `buildBoard()` / `updateCell()` | DOM 增量更新、主题、动效、无障碍 |

## C 版里发现的几个小问题（Web 版已规避）

1. `vice_mine/game.c` 中“已翻开坐标”只打印提示但没 `continue`，会继续执行后续翻开逻辑。
2. `vice_mine` 的胜利判断用 `win++` 只统计输入次数，泛洪展开后计数不准确。
3. 原版 `MineSet` 用 `rand() % r + 1` 的拒绝采样，极端情况下循环次数不可控；且首击可能直接踩雷。
4. `ImproveMine` 递归深度与空白区大小成正比，高级难度下存在栈溢出风险。
