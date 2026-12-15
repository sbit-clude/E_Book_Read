# E-Book-Read 开发说明

面向开发者的实现细节、技术选型与验证入口。用户向的使用说明见 [README](../README.md)。

## 1. 技术选型

原版 [CheatReader](https://github.com/yaoyao2mm/cheatreader) 是 Flutter 桌面应用。本机没有
Visual Studio + Desktop development with C++ 与 Windows SDK，无法编译 Flutter 的 Windows 产物，
因此这里用 **Electron（Node.js + Chromium）** 复刻同一套行为：

| 原版 | 本复刻 |
| --- | --- |
| Flutter Widget 树 | HTML + CSS（Material 3 用 CSS 还原） |
| `TextPainter` 测量 + 手写换行 | Canvas `measureText` + 同一套指数/二分查找与标点回退 |
| `window_manager`（无边框/透明/置顶/手动缩放） | Electron `BrowserWindow`（frameless + transparent + 自绘 8 向缩放） |
| `shared_preferences` | 同一个 JSON 文件、同一批 `flutter.reader.*` 键 |
| `bookshelf.json` | 同一个文件、同名字段、同样的事务写入 |
| `tray_manager` / `hotkey_manager` | Electron `Tray` / `globalShortcut` |
| `archive` + `xml` + `html` + `syncfusion_flutter_pdf` | `jszip` + `fast-xml-parser` + `cheerio` + `pdfjs-dist` + `image-size` |

## 2. 窗口

- 无边框、背景全透明、无阴影；默认 760×308 居中，最小 320×84
- 整个客户区可拖动窗口；边缘/四角 10px 可缩放（单行模式只允许左右）
- 单行↔多行切换时按原版公式改窗口尺寸：
  - 单行高度 `max(28, 20*字号*行距 + 18)`
  - 单行自动宽度 `clamp(320, min(当前宽, 680), 560*clamp(字号,1,1.35))`
  - 多行默认高度 `max(84, 20*字号*行距*5 + 8)`
- 右键打开控制面板时窗口临时放大到 760×760 并按屏幕边界收缩，关闭后恢复原位原尺寸
- **拖动稳定性**：Windows/Electron 在移动透明无边框窗口时会把 `getBounds()` 的尺寸每次多算 1px。
  因此窗口控制器维护一个 `canonicalSize`，拖动时用固定尺寸 `setBounds`，位置移动不会改变大小。

## 3. 阅读

- 单行/多行两种模式；多行可见行数 `max(1, floor((H - 2*纵向内边距) / 行高))`
- 断行：字素簇（`Intl.Segmenter`）+ 指数搜索 + 二分查找，`preferPunctuationLineBreaks`
  时按原版三个标点集合（`_noLineStart` / `_noLineEnd` / `_punctuation`）回退最多 16 个字符
- 滚轮每 56px 一档（四舍五入，最少 1 档），方向键逐视觉行，PageUp/PageDown 步长
  `max(1, 可见行数 - 翻页保留行数)`（`可见行数` 取当前实际渲染的视觉行数）
- 空格前进、Shift+空格后退、Ctrl+Q / ⌘Q 退出
- 跳转到行号 / 页号 / 百分比，搜索并「上一个 / 下一个」
- 自动翻页（整页或逐行，1–60 秒可调，到结尾自动关闭并提示）

### 3.1 文本层级（V1.0.0 新增）

内容以「源行」保存，渲染前逐行分类：

| 类型 | 识别方式 | 样式 |
| --- | --- | --- |
| `title` | `#`、`##` 标记；`第 X 章`、Chapter N、目录/序言/后记等；`isChapterTitle` | 强调色、1.3×、粗体 700、上下留白 |
| `heading` | `###`–`######`、`1.1 …`、`一、…`、（一）…、全大写英文；`isSectionHeading` | 强调色、1.14×、600、留白 |
| `body` | 其余文本 | 正文色、中文首行缩进 2 字、段间距 0.22 行 |
| `quote` | 行首 `>` | 0.62 透明度、斜体 |
| `blank` | 空行 | 0.4 倍行高 |
| `image` | `\u0001IMG:name|w|h\u0001` 标记行 | 缩略图（高度上限窗口 55%）、单击放大 |

强调色由正文字色派生（HSL 加饱和度，深底取亮金、浅底取棕）。分页按逐项实际高度填充，
`pageStepCount` 用实际显示行数计算，翻页时保留重叠行不丢行。多行模式下标题/图片不会在单行模式里放大
（单行模式被压缩为同一字号）。

### 3.2 图片（V1.0.0 新增）

- 导入时从 epub / html / md / docx / fb2 提取内嵌图片，写入书库目录旁的 `<副本名>.assets/`
- 正文插入 `\u0001IMG:<文件名>|<宽>|<高>\u0001` 行，渲染时映射为 `file://` 缩略图
- 单击图片放大为全屏遮罩（点击任意处或 Esc 关闭）；为了兼容双击，遮罩开启后 350ms 内的点击被忽略
- 指针捕获会把 click/dblclick 重定向到阅读面，因此放大由「在图片上按下并抬起且未拖动」触发；
  图片自身也绑定 click/dblclick 作为文本选择模式下的兜底
- 旧版本导入的托管副本没有图片；`openBookByPath` 会在记录缺少 `imageScanVersion` 时，若源文件仍在
  且副本不含图片标记，就从源文件重新提取一次（`imageScanVersion` 记录在 `bookshelf.json`）
- PDF 仍只抽文本层，不提取图片

## 4. 外观

- 字号 0.5–1.4（基础 20px）、行距 1.2–2.0、阅读宽度 55%–100%、背景透明度 0–100%
- 字色三态：`adaptive`（按背景明暗自适应 + 亮度系数 0.35–1.0）、`custom`（8 个快捷色 + HSL 三滑杆）
- 背景 `automatic / white / black`；`automatic` 且透明度 < 0.78 时自动改用浅色底
- 透明模式：去掉所有底色，文字加 5 层光晕（4×1px blur 1.2 + 1×2px blur 12），仍可整体拖动/右键
- 字体：默认 / 衬线 / 等宽 / 自定义（ttf、otf，运行时加载）
- 阅读过渡动画（90ms，easeOutCubic，位移 ±0.22 行高）
- 唤回高亮：从托盘或任务栏唤回时 `#FFD166` 3px 边框 + 光晕，1.5 秒后淡出
- 底部 3px 阅读进度条，颜色取强调色、50% 透明度

## 5. 系统集成

- **老板键**：系统级热键（`Ctrl+Shift+B` 默认），隐藏时同时隐藏任务栏图标与鼠标命中，再按一次恢复
  - 与原文一致：只有含 Ctrl/Alt/Shift/Meta 或 F1–F24 的组合才会注册为系统级
- **托盘**：开启「隐藏任务栏图标」或老板键隐藏时出现，菜单为「显示 {应用名} / 退出」
- **始终置顶**、**隐藏任务栏图标**、**唤回高亮**开关
- **应用伪装**：CheatReader / Code Editor / Dev Studio / Terminal / Notes 五套图标，
  可自定义显示名称，同时改窗口标题、任务栏图标与托盘图标
- `--reset-display` / `--safe-mode`：复位显示相关设置（单行、透明模式、任务栏图标、透明度≥0.94、自适应字色、亮度 1.0）并写盘

## 6. 导入格式

| 扩展名 | 处理方式 |
| --- | --- |
| `.txt` | BOM（UTF-8/UTF-16LE/BE）→ UTF-8 严格解码 → GBK → UTF-16LE/BE 候选，按 4096 字符打分择优 |
| `.md` / `.markdown` | 去代码块/行内代码/强调符，保留标题标记（`#`）、引用（`>`)与本地图片 |
| `.html` / `.htm` / `.xhtml` | 去 script/style/noscript，按块级元素断行抽正文；h1–h6 加 `#` 前缀；提取 img |
| `.fb2` | 解析 `body`，按 section/title/p/subtitle/poem/stanza/v 断行；`binary` 图片内嵌 |
| `.epub` | `META-INF/container.xml` → OPF → 按 spine（`itemref`）顺序抽每章 HTML；按章节路径解析图片 |
| `.docx` | 解析 `word/document.xml`，逐段落取文本；Heading 样式加 `#`；`document.xml.rels` 定位图片 |
| `.pdf` | pdfjs 文本层抽取；扫描件或纯图 PDF 会提示无法读取 |

导入后保存 UTF-8 托管副本与 `.assets` 图片目录，重启后仍可恢复阅读进度。

## 7. 数据位置与兼容性

与原版一致，可互相接力阅读：

```
%APPDATA%\com.example\cheatreader\shared_preferences.json   # 设置（flutter.reader.*）
%APPDATA%\CheatReader\library\bookshelf.json                # 书架与阅读进度
%APPDATA%\CheatReader\library\<微秒时间戳>_<书名>.txt        # 托管副本
%APPDATA%\CheatReader\library\<...>.assets\                 # 图片（本作新增，原版不读）
```

字段名、枚举名、默认值、clamp 规则、副本命名与原子写入方式都按原实现移植。

调试时可用环境变量把数据目录指到别处：

```powershell
$env:CHEATREADER_PREFS_DIR='D:\tmp\prefs'
$env:CHEATREADER_LIBRARY_DIR='D:\tmp\library'
```

## 8. 与原版的已知实现差异

1. **M3 组件是 CSS 还原**，按钮/开关/分段控件/滑杆/对话框的圆角、配色、禁用态一致，
   但没有 Material 的点击水波纹与 Elevation 过渡动画；滑杆没有拖动时的数值气泡。
2. **文本测量**用 Canvas `measureText` + `letterSpacing: 0.2px`，与 Flutter `TextPainter`
   可能有亚像素级差异，极少数行的断点会差一个字符。
3. **文件书签**（macOS security-scoped bookmark）在 Windows 上原本就是 `null`，这里同样恒为 `null`。
4. **图标**用 Material Design Icons 官方 SVG 内联，与 Flutter 的 `Icons.*_rounded` 同源但个别字重略有差别。
5. 面板滚动条是原生滚动条样式，与原版 Flutter `Scrollbar` 的粗细/圆角略有不同。
6. 多显示器、DPI 缩放下的窗口尺寸取整由 Windows/Electron 决定，可能与 Flutter 差 1–2px。
7. 本作仅发布 Windows x64 构建；原版 Flutter 支持 macOS / Windows / Linux。
8. 本作新增文本层级、图片、进度条等阅读增强，原版不提供。

## 9. 目录结构

```
src/main/main.js                 主进程：窗口、IPC、托盘、热键、导入、版本检查
src/main/window-controller.js    窗口尺寸策略与拖动尺寸稳定
src/main/store.js                设置与书架持久化（同 shared_preferences / bookshelf.json）
src/main/importers.js            格式文本提取 + 标题/图片 + 编码探测
src/main/hotkeys.js              老板键系统级注册与合法性判定
src/main/tray.js                 托盘图标与菜单
src/main/m3-tokens.json          Material 3 配色（由 seed #7F8A99 生成）
src/preload/preload.js           contextBridge 暴露的受限 API
src/renderer/index.html          阅读面 + 面板骨架 + 图片遮罩
src/renderer/styles.css          阅读面、M3 组件与图片样式
src/renderer/app.js              阅读控制器：层级排版、断行、翻页、图片、拖拽、缩放
src/renderer/panel.js            控制面板（书架/定位/设置/快捷键/关于）
src/renderer/i18n.js             中英文案（由 arb 生成）
src/renderer/icons.js            Material 图标 SVG（生成）
tools/                           生成脚本 + 自动化验证脚本
docs/screenshots/                README 截图（测试书生成）
```

生成脚本（改了文案/图标/配色种子才需要跑，依赖 `_reference/` 内原版 arb）：

```bash
npm run gen:i18n     # lib/l10n/*.arb -> src/renderer/i18n.js
npm run gen:icons    # @material-design-icons/svg -> src/renderer/icons.js
npm run gen:tokens   # 重新计算 M3 配色
```

## 10. 开发期验证入口

这些参数只在显式传入时生效，正常使用不受影响：

```bash
electron . --screenshot=out.png [--screenshot-delay=2400] [--with-panel] [--panel-scroll=900]
electron . --debug-script=tools/debug-scripts/navigation.js --screenshot=out.png
```

- `--screenshot`：加载完成后截图并退出，同时把关键元素几何信息写到 `out.png.txt`
- `--with-panel`：截图前自动右键打开控制面板
- `--debug-script`：注入一段脚本执行，结果写入 `out.png.result.txt`（用于自动化回归）
- `--no-sandbox`：在受限执行环境（拿不到 Chromium 沙箱权限）中启动时需要；正常双击不需要

`tools/debug-scripts/` 里包含导航、面板、缩放、拖动稳定性、图片点击放大、层级排版等回归脚本。
`tools/make_test_books.py` 生成带图片/标题的测试 epub/md/html/docx。

## 11. 发布与维护

仓库已推送到 <https://github.com/sbit-clude/E_Book_Read>（`master` 分支）。

```bash
npm run dist                     # 打便携版 dist/E-Book-Read.exe
git add -A && git commit -m "…"
git push
node tools/publish-release.js --tag v1.0.0 --title "E-Book-Read V1.0.0" \
     --notes docs/release-notes/v1.0.0.md   # 创建/更新 GitHub Release 并上传 exe
```

`.gitignore` 忽略 `node_modules/`、`dist/`、`_cache/`、`_testdata/`、`_reference/` 与日志。

## 12. 许可证

本仓库整体采用 [CheatReader Non-Commercial License 1.0](../LICENSE)（与原项目相同）。
原始作品 Copyright (c) 2026 yaoyao2mm，本仓库修改 Copyright (c) 2026 MapleLeaf。
图标、界面文案与部分阅读逻辑移植自原项目，仅限个人非商业使用。
