# E-Book-Read（CheatReader 复刻版）

参考 `D:\appstore\CheatReader`（v0.1.35+1）与源码仓库
<https://github.com/yaoyao2mm/cheatreader> 复刻的 Windows 桌面悬浮阅读器：
一个挂在桌面角落、只占很小一块区域的多格式电子书阅读器，支持「只留文字」的透明模式。

界面、交互、窗口尺寸公式、断行算法、设置项、持久化文件格式全部按原版源码逐条对齐。

---

## 0. V1.0.0 新增（作者 MapleLeaf）

- **窗口只可拖动，不可缩放**：移除了边缘拖拽缩放；拖动时只改变位置，窗口大小保持恒定（同时绕开了 Electron 在 Windows 上拖动会让窗口每次长 1px 的问题）
- **标题 / 段落层次**：章标题（“第 X 章”、Markdown `#`、epub/docx 的 Heading 样式）用强调色 + 更大字号 + 粗体；小节标题（`##`、`1.1 …`）次级强调；正文段落首行缩进并增加段间距；引用行用弱化斜体
- **阅读进度条**：窗口底部新增 3px 进度条，随时能看到读到全书什么位置
- **图片支持**：从 epub / html / md / docx / fb2 中提取内嵌图片并随书保存；正文里显示缩略图，**双击图片放大**（点击任意处或按 Esc 关闭）
  - 旧版本导入过的书，首次用新版打开时会自动从原文件重新提取一次（含图片与标题结构）
- **版本/作者**：关于面板显示 `V1.0.0` 和 `作者：MapleLeaf`，exe 属性里的公司与版权也改为 MapleLeaf

> 说明：PDF 仍只抽取文字层，不提取内嵌图片。

---

## 1. 技术选型说明

原版是 Flutter 桌面应用。本机没有 Visual Studio + Desktop development with C++，
也没有 Windows SDK，**无法编译 Flutter 的 Windows 产物**（`flutter windows build` 依赖 MSVC 工具链，安装需要管理员权限）。

因此这里用 **Electron（Node.js + Chromium）** 复刻同一套行为：

| 原版 | 本复刻 |
| --- | --- |
| Flutter Widget 树 | HTML + CSS（Material 3 用 CSS 还原） |
| `TextPainter` 测量 + 手写换行 | Canvas `measureText` + 同一套指数/二分查找与标点回退 |
| `window_manager`（无边框/透明/置顶/手动缩放） | Electron `BrowserWindow`（frameless + transparent + 自绘 8 向缩放） |
| `shared_preferences` | 同一个 JSON 文件、同一批 `flutter.reader.*` 键 |
| `bookshelf.json` | 同一个文件、同名字段、同样的事务写入 |
| `tray_manager` / `hotkey_manager` | Electron `Tray` / `globalShortcut` |
| `archive`+`xml`+`html`+`syncfusion_flutter_pdf` | `jszip` + `fast-xml-parser` + `cheerio` + `pdfjs-dist` |

---

## 2. 运行与打包

> 当前交付版：**E-Book-Read 1.0.0**，便携单文件 `dist/E-Book-Read.exe`，书本图标；桌面已放置 `C:\Users\MapleLeaf\Desktop\E-Book-Read.exe`。

依赖已安装（`node_modules`）。

```bash
npm start          # 开发运行
npm run dist       # 打包：便携版 + 安装包（输出到 dist/）
npm run pack       # 只打未压缩目录 dist/win-unpacked
```

打包产物：

- `dist/E-Book-Read.exe`：便携版（免安装），双击即用（首次启动解压约 15 秒）
- `dist/win-unpacked/E-Book-Read.exe`：免安装目录版（未压缩）

> 本机因为处于受限执行环境，直接启动会因 Chromium 沙箱拿不到权限而退出（0x80000003）。
> 在该环境下请加 `--no-sandbox` 启动；正常双击运行不需要。

---

## 3. 功能对照

### 窗口

- 无边框、背景全透明、无阴影，默认 760×308 居中，最小 320×84
- 整个客户区都可以拖动窗口；边缘 10px 可缩放（单行模式只允许左右）
- 单行↔多行切换时按原版公式改窗口尺寸：
  - 单行高度 `max(28, 20*字号*行距 + 18)`
  - 单行自动宽度 `clamp(320, min(当前宽, 680), 560*clamp(字号,1,1.35))`
  - 多行默认高度 `max(84, 20*字号*行距*5 + 8)`
- 右键打开控制面板时窗口临时放大到 760×760 并按屏幕边界收缩，关闭后恢复原位原尺寸

### 阅读

- 单行/多行两种模式；多行可见行数 `max(1, floor((H - 2*纵向内边距) / 行高))`
- 断行：字素簇（`Intl.Segmenter`）+ 指数搜索 + 二分查找，`preferPunctuationLineBreaks`
  时按原版三个标点集合（`_noLineStart` / `_noLineEnd` / `_punctuation`）回退最多 16 个字符
- 滚轮每 56px 一档（四舍五入，最少 1 档），方向键逐视觉行，PageUp/PageDown 步长
  `max(1, 可见行数 - 翻页保留行数)`
- 空格前进、Shift+空格后退、Ctrl+Q / ⌘Q 退出
- 跳转到行号 / 页号 / 百分比，搜索并「上一个 / 下一个」
- 自动翻页（整页或逐行，1–60 秒可调，到结尾自动关闭并提示）

### 外观

- 字号 0.5–1.4（基础 20px）、行距 1.2–2.0、阅读宽度 55%–100%、背景透明度 0–100%
- 字色三态：`adaptive`（按背景明暗自适应 + 亮度系数 0.35–1.0）、`custom`（8 个快捷色 + HSL 三滑杆）
- 背景 `automatic / white / black`；`automatic` 且透明度 < 0.78 时自动改用浅色底
- 透明模式：去掉所有底色，文字加 5 层光晕（4×1px blur 1.2 + 1×2px blur 12），仍可整体拖动/右键
- 字体：默认 / 衬线 / 等宽 / 自定义（ttf、otf，运行时加载）
- 阅读过渡动画（90ms，easeOutCubic，位移 ±0.22 行高）
- 唤回高亮：从托盘或任务栏唤回时 `#FFD166` 3px 边框 + 光晕，1.5 秒后淡出

### 系统集成

- **老板键**：系统级热键（`Ctrl+Shift+B` 默认），隐藏时同时隐藏任务栏图标与鼠标命中，再按一次恢复
  - 与原文一致：只有含 Ctrl/Alt/Shift/Meta 或 F1–F24 的组合才会注册为系统级
- **托盘**：开启「隐藏任务栏图标」或老板键隐藏时出现，菜单为「显示 {应用名} / 退出」
- **始终置顶**、**隐藏任务栏图标**、**唤回高亮**开关
- **应用伪装**：CheatReader / Code Editor / Dev Studio / Terminal / Notes 五套图标，
  可自定义显示名称，同时改窗口标题、任务栏图标与托盘图标
- `--reset-display` / `--safe-mode`：复位显示相关设置（单行、透明模式、任务栏图标、透明度≥0.94、自适应字色、亮度 1.0）并写盘

### 导入格式

| 扩展名 | 处理方式 |
| --- | --- |
| `.txt` | BOM（UTF-8/UTF-16LE/BE）→ UTF-8 严格解码 → GBK → UTF-16LE/BE 候选，按 4096 字符打分择优 |
| `.md` / `.markdown` | 去代码块、行内代码、图片、标题/引用/列表标记、强调符，保留链接文字 |
| `.html` / `.htm` / `.xhtml` | 去 script/style/noscript，按块级元素断行抽正文 |
| `.fb2` | 解析 `body`，按 section/title/p/subtitle/poem/stanza/v 断行 |
| `.epub` | `META-INF/container.xml` → OPF → 按 spine（`itemref`）顺序抽每章 HTML 文本 |
| `.docx` | 解析 `word/document.xml`，逐段落取文本（tab→空格、br→换行、noBreakHyphen→`-`） |
| `.pdf` | pdfjs 文本层抽取；扫描件会提示无法读取 |

导入后会像原版一样保存一份 UTF-8 托管副本到书库目录，重启后仍可恢复阅读进度。

### 语言

中/英全量 168 条文案（含复数形式），默认跟随系统。

---

## 4. 数据位置与兼容性

与原版完全一致，可直接读取现有数据：

```
%APPDATA%\com.example\cheatreader\shared_preferences.json   # 设置（flutter.reader.*）
%APPDATA%\CheatReader\library\bookshelf.json                # 书架与阅读进度
%APPDATA%\CheatReader\library\<微秒时间戳>_<书名>.txt        # 托管副本
```

字段名、枚举名、默认值、clamp 规则、副本命名与原子写入方式都按原实现移植，
因此两个程序可以互相接力阅读（同一本书、同一行）。

调试时可用环境变量把数据目录指到别处：

```powershell
$env:CHEATREADER_PREFS_DIR='D:\tmp\prefs'
$env:CHEATREADER_LIBRARY_DIR='D:\tmp\library'
```

---

## 5. 已知差异

1. **M3 组件是 CSS 还原**，按钮/开关/分段控件/滑杆/对话框的圆角、配色、禁用态一致，
   但没有 Material 的点击水波纹与 Elevation 过渡动画；滑杆没有拖动时的数值气泡。
2. **文本测量**用 Canvas `measureText` + `letterSpacing: 0.2px`，与 Flutter `TextPainter`
   可能有亚像素级差异，极少数行的断点会差一个字符。
3. **文件书签**（macOS security-scoped bookmark）在 Windows 上原本就是 `null`，这里同样恒为 `null`。
4. **图标**用 Material Design Icons 官方 SVG 内联，与 Flutter 的 `Icons.*_rounded` 同源但个别字重略有差别。
5. 面板滚动条是原生滚动条样式，与原版 Flutter `Scrollbar` 的粗细/圆角略有不同。
6. 多显示器、DPI 缩放下的窗口尺寸取整由 Windows/Electron 决定，可能与 Flutter 差 1–2px。

---

## 6. 目录结构

```
src/main/main.js                 主进程：窗口、IPC、托盘、热键、导入、版本检查
src/main/window-controller.js    窗口尺寸策略（对应 platform_window_controller_desktop.dart）
src/main/store.js                设置与书架持久化（同 shared_preferences / bookshelf.json）
src/main/importers.js            七种格式的文本提取 + 编码探测
src/main/hotkeys.js              老板键系统级注册与合法性判定
src/main/tray.js                 托盘图标与菜单
src/main/m3-tokens.json          Material 3 配色（由 seed #7F8A99 生成）
src/preload/preload.js           contextBridge 暴露的受限 API
src/renderer/index.html          阅读面 + 面板骨架
src/renderer/styles.css          阅读面与 M3 组件样式
src/renderer/app.js              阅读控制器：断行、翻页、滚轮、拖拽、缩放、切换
src/renderer/panel.js            控制面板（书架/定位/设置/快捷键/关于）
src/renderer/i18n.js             中英文案（由 arb 生成）
src/renderer/icons.js            Material 图标 SVG（生成）
tools/                           生成脚本 + 自动化验证脚本
_reference/                      原版源码、两份规格文档、验证截图
```

生成脚本（改了文案/图标/配色种子才需要跑）：

```bash
npm run gen:i18n     # lib/l10n/*.arb -> src/renderer/i18n.js
npm run gen:icons    # @material-design-icons/svg -> src/renderer/icons.js
npm run gen:tokens   # 重新计算 M3 配色
```

---

## 7. 开发期验证入口

这些参数只在显式传入时生效，正常使用不受影响：

```bash
electron . --screenshot=out.png [--screenshot-delay=2400] [--with-panel] [--panel-scroll=900]
electron . --debug-script=tools/debug-scripts/navigation.js --screenshot=out.png
```

- `--screenshot`：加载完成后截图并退出，同时把关键元素几何信息写到 `out.png.txt`
- `--with-panel`：截图前自动右键打开控制面板
- `--debug-script`：注入一段脚本执行，结果写入 `out.png.result.txt`（用于自动化回归）

`tools/debug-scripts/` 里已有滚轮/键盘/双击切换、右键面板、跳转/搜索/自动翻页/老板键三组脚本。

---

## 8. 许可证

本仓库**整体采用** [CheatReader Non-Commercial License 1.0](LICENSE)（与原项目
[yaoyao2mm/cheatreader](https://github.com/yaoyao2mm/cheatreader) 相同）：允许个人学习、研究、
交流等非商业用途的使用、阅读、修改与分发；未经原作者书面许可不得商用、售卖或付费分发。

- 原始作品：Copyright (c) 2026 yaoyao2mm
- 本仓库的 Electron 复刻与 V1.0.0 功能修改：Copyright (c) 2026 MapleLeaf
- 图标资源（`assets/`）、界面文案（`src/renderer/i18n.js`）与部分阅读逻辑移植自原项目

许可证要求任何副本、修改或分发都保留原有版权声明、许可证全文与署名，因此请勿删除 `LICENSE`
文件。如需商业使用，请先取得原作者 yaoyao2mm 的书面许可。

### 推送到 GitHub

本仓库已推送到 <https://github.com/sbit-clude/E_Book_Read>（`master` 分支）。
`.gitignore` 忽略 `node_modules/`、`dist/`、`_cache/`、`_testdata/`、`_reference/` 与日志文件。
后续更新流程：

```bash
git add -A
git commit -m "说明本次改动"
git push
```

Windows 上如凭据过期，Git Credential Manager 会弹出浏览器窗口重新授权。

