# 扫雷 · Minesweeper（Web / PWA）

把 C 语言练手项目里的扫雷（`legacy-c/`）封装、重写并打磨成的网页应用：**零运行时依赖、可安装、离线可玩**，并配齐了上架 / 发布所需的工程与文档。

> 🌐 在线访问：**https://zyx0816.github.io/minesweeper-app/**（GitHub Pages，HTTPS，手机 / 电脑浏览器直接打开，可安装为 PWA）
> 📦 源码仓库：<https://github.com/zyx0816/minesweeper-app>

![桌面端界面](docs/screenshot-desktop.png)

## 亮点

**玩法与体验**

- 三档经典难度：初级 9×9 / 10 雷，中级 16×16 / 40 雷，高级 16×30 / 99 雷
- **首击安全**：首次点击的格子及其 8 邻域不会布雷（空间不足时至少保证点击格安全）
- 空白区自动泛洪展开；插旗（右键 / 长按 / 标旗模式）；快捷展开（双击数字 / 中键 / `C` 键）
- 计时器、剩余雷数、笑脸重开、各难度最佳纪录（本地保存）
- 深色 / 浅色主题、Web Audio 合成音效（可静音）、胜负弹窗
- 全键盘操作（方向键 + roving tabindex）+ ARIA 标签；适配 `prefers-reduced-motion`

**工程与发布**

- 纯 HTML / CSS / JavaScript（ES Modules），**零运行时依赖、无需构建、无需 `npm install`**
- PWA：`manifest.webmanifest` + `sw.js`（离线可用）+ 安装按钮引导 + maskable 图标
- 图标与截图均由脚本自动生成（零依赖）
- `node --test` 覆盖引擎与存储的 23 项单元测试；`npm run smoke` 用真实无头浏览器跑端到端冒烟测试（含 Service Worker 离线重载验证）
- 隐私政策页 `privacy.html`、发布指南 `docs/PUBLISHING.md`

## 快速开始

需要 Node.js ≥ 18（本项目在 Node 24 下开发验证）。

```powershell
cd minesweeper-app
npm start          # 等价于 node scripts/serve.mjs
# 浏览器打开 http://127.0.0.1:4173/
```

Windows 下也可以直接双击项目根目录的 **`start.bat`**：它会自动启动本地服务器并打开浏览器。

- **不要直接双击 `index.html`**：浏览器会拦截 ES Module 脚本，页面无法运行（页面顶部会出现操作指引）。
- 需要 Node.js（本机已安装）。如果提示端口被占用，可换端口：`node scripts/serve.mjs --port 4180`，然后访问 `http://127.0.0.1:4180/`。

### 让别人也能访问

`http://127.0.0.1:4173/` 只对本机有效，发给别人打不开。分享有两种方式：

- **同一 Wi-Fi / 局域网（临时）**：双击项目根目录的 **`start-lan.bat`**（会弹出 UAC 请求管理员权限，仅放行「专用/域网络」的 4173 端口并启动服务）。窗口里会显示 `http://<你的局域网IP>:4173/`，对方连同一个 Wi-Fi 后用浏览器打开即可。关闭最小化的黑色服务窗口即停止共享；电脑 IP 变化后需要重新查看。
- **公网永久访问（推荐）**：把 `release/minesweeper-app-1.0.0.zip` 解压后的文件（或整个项目目录）上传到静态托管：
  - **GitHub Pages**：新建 Public 仓库 → 上传文件 → Settings → Pages → Source 选 `Deploy from a branch` → 选 `main` 和 `/(root)` → 保存后得到 `https://<用户名>.github.io/<仓库名>/`
  - **Cloudflare Pages / Netlify / Vercel**：新建站点 → 直接上传该目录（无需构建命令、无需输出目录设置）
  - 部署后是 `https://` 地址，任何人均可访问，还可安装为 PWA、离线游玩
- 免费临时隧道（cloudflared / localtunnel / pinggy 等）在部分网络下不稳定，不建议作为正式分享方式。

## 操作方式

| 场景 | 操作 |
| --- | --- |
| 鼠标 | 左键翻开；右键插旗；双击已翻开的数字或中键 = 快捷展开 |
| 触屏 | 轻点翻开；长按约 0.45 秒插旗；或开启「标旗模式」，点击即插旗 |
| 键盘 | 方向键 / `Home` / `End` 移动焦点；`Enter` / 空格翻开；`F` 插旗；`C` 快捷展开；`R` 重开 |

> 快捷展开规则：已翻开的数字周围旗子数等于该数字时，翻开其余未插旗的邻格；若旗子插错，会直接踩雷。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm start` | 启动本地静态服务器（默认 `127.0.0.1:4173`） |
| `npm test` | 运行 `node --test` 单元测试（18 项引擎 + 5 项存储） |
| `npm run smoke` | 无头 Edge / Chrome 端到端冒烟测试（需本机有 Edge 或 Chrome） |
| `npm run deploy` | 一键部署 / 更新到 GitHub Pages（设备码授权或 `GITHUB_TOKEN`） |
| `npm run check` | 对所有 JS 文件执行 `node --check` 语法检查 |
| `npm run icons` | 重新生成 `assets/icons/*.png` |
| `npm run shots` | 用无头浏览器重新生成 `docs/screenshot-*.png` |

## 目录结构

```
minesweeper-app/
├─ index.html                 游戏页面
├─ privacy.html               隐私政策页（上架必备）
├─ styles.css                 全部样式（主题变量 / 响应式 / 弹窗 / 说明页）
├─ manifest.webmanifest       PWA 清单（名称、图标、截图、独立窗口）
├─ sw.js                      Service Worker：App Shell 离线缓存
├─ src/
│  ├─ game.js                 核心引擎（纯逻辑，C 版移植 + 优化）
│  ├─ main.js                 UI：渲染、交互、计时、纪录、主题、PWA
│  ├─ storage.js              localStorage 封装与数据清洗
│  └─ audio.js                Web Audio 音效合成
├─ tests/
│  ├─ game.test.mjs           引擎单元测试（18 项）
│  └─ storage.test.mjs        存储单元测试（5 项）
├─ scripts/
│  ├─ serve.mjs               零依赖本地静态服务器
│  ├─ generate-icons.mjs      零依赖 PNG 图标生成器
│  ├─ smoke.mjs               CDP 端到端冒烟测试
│  ├─ capture-screenshots.mjs 截图生成
│  └─ deploy-github.mjs       一键部署到 GitHub Pages
├─ assets/
│  ├─ favicon.svg
│  └─ icons/                  icon-192 / icon-512 / icon-maskable-512 / apple-touch-icon
├─ docs/
│  ├─ PUBLISHING.md           发布 / 上架指南
│  └─ screenshot-*.png        界面截图（README 与商店素材）
├─ legacy-c/                  原 C 语言版扫雷源码 + C→JS 对照说明
├─ start.bat                  Windows 一键启动脚本（启动服务并打开浏览器）
├─ start-lan.bat              Windows 局域网共享脚本（管理员放行防火墙 + 启动）
├─ release/                   发布压缩包（可直接上传静态托管）
├─ package.json
└─ LICENSE
```

## 从 C 到 Web：封装与优化

原 C 源码完整保留在 `legacy-c/`（`minesweeper/` 与 `vice_mine/` 两个版本，未改一行），游戏规则由 `src/game.js` 移植重写，UI 与交互由 `src/main.js` 实现。详细函数对照表见 [legacy-c/README.md](legacy-c/README.md)。

主要优化：

| 原 C 版 | Web 版 |
| --- | --- |
| 二维字符数组 + 加边棋盘 | 一维 `Uint8Array` + 统一邻域封装 |
| `rand()` 拒绝采样布雷，首击可能踩雷 | **首击安全区** + 部分 Fisher-Yates 洗牌 |
| 每次输入都重新统计落雷数 | 布雷后一次预计算 `adjacent[]` |
| `ImproveMine` 递归泛洪 | 显式栈迭代泛洪，大棋盘不栈溢出 |
| 仅 9×9 / 10 雷，无插旗、无计时 | 三档难度、插旗、快捷展开、计时、最佳纪录、主题、音效、键盘与无障碍 |

同时在移植中规避了原 C 版的几个问题：`vice_mine` 中「已翻开坐标」缺少 `continue` 导致重复处理、`win++` 只统计输入次数导致泛洪后胜利判断不准、递归深度随空白区增长等。

### 引擎 API 速览（`src/game.js`）

```js
import { MinesweeperGame, STATUS, DIFFICULTY_PRESETS } from './src/game.js';

const game = new MinesweeperGame({ rows: 9, cols: 9, mines: 10 }); // 可注入 rng 便于测试
game.reveal(4, 4);      // { ok, revealed: number[], hitMine, status }
game.toggleFlag(0, 0);  // { ok, flagged, status }
game.chord(4, 4);       // 快捷展开
game.status;            // 'ready' | 'playing' | 'won' | 'lost'
game.minesLeft;         // 剩余雷数（可为负）
```

引擎完全无 DOM 依赖，因此可以脱离浏览器跑测试；UI 只负责把返回值映射成 DOM 更新。

## 测试与验证

```powershell
npm run check   # 语法检查
npm test        # 单元测试：首击安全、布雷数量、邻雷计算、泛洪、插旗、胜负、快捷展开、存储清洗等
npm run smoke   # 端到端：初始渲染 / 首击 / 插旗 / 难度切换 / 主题音效 / 键盘 / 失败弹窗 / SW 离线重载
```

`npm run smoke` 会临时启动本地服务器与无头 Edge / Chrome，通过 DevTools Protocol 驱动真实页面并模拟断网刷新，验证 PWA 离线能力；找不到浏览器时会提示可用 `BROWSER_PATH` 指定路径。

## 发布与上架

### 已配置：一键部署到 GitHub Pages

```powershell
npm run deploy
```

脚本 `scripts/deploy-github.mjs` 会：GitHub 设备码授权（或读取环境变量 `GITHUB_TOKEN`）→ 创建 / 复用仓库 → 提交并推送到 `main`（SSH）→ 开启 GitHub Pages → 等待构建并校验公网资源。
当前线上地址：**<https://zyx0816.github.io/minesweeper-app/>**（仓库：<https://github.com/zyx0816/minesweeper-app>）。

本项目是标准 PWA：部署到 HTTPS 后即可作为网页发布，也可以用 PWABuilder 打包进 Microsoft Store / Google Play 等商店。完整检查清单与各商店提交步骤见 **[docs/PUBLISHING.md](docs/PUBLISHING.md)**。

要点：

1. 部署到任意 HTTPS 静态托管（GitHub Pages / Cloudflare Pages / Netlify / Vercel / 自有服务器均可，项目全部使用相对路径，子路径部署无需改动）。
2. 发新版本时同步修改 `sw.js` 的 `CACHE_NAME` 版本号，避免用户停留在旧缓存。
3. 上架前准备：图标（已生成）、截图（已生成）、隐私政策 URL（`/privacy.html`）、应用描述与开发者账号。

## 浏览器支持与限制

- 需要支持 ES Modules、`<dialog>`、Service Worker 的现代浏览器：Chrome / Edge 90+、Safari 15.4+、Firefox 98+。
- 离线与安装能力要求 HTTPS（或 `localhost`）。
- 浏览器禁用存储时游戏仍可正常运行，只是偏好与纪录不会保存。
- 音效使用 Web Audio 现场合成，受浏览器自动播放策略约束，首次交互后才会真正发声。
- 高级难度在窄屏手机上会保持最小 16px 格子并允许棋盘横向滚动（避免格子过小无法点击）。

## 隐私

不收集、不上传任何数据；主题、音效与最佳成绩仅保存在本机 `localStorage`。详见 [privacy.html](privacy.html)。

## License

[MIT](LICENSE)
