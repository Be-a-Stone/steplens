<div align="center">

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/stepslens-logo-horizontal-dark.png">
    <img src="assets/brand/stepslens-logo-horizontal-light.png" alt="StepLens · easy" height="96">
  </picture>
</p>

**在真实操作中，自动产出图文并茂的分步文档。**

<img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Android-1b7568" alt="Platform" width="312">

![Core](https://img.shields.io/badge/core-Rust-1b7568?logo=rust&logoColor=white)
![Shell](https://img.shields.io/badge/shell-Tauri%202-24C8DB?logo=tauri&logoColor=white)
![UI](https://img.shields.io/badge/UI-React%2019-2f72a8?logo=react&logoColor=white)
![Fully local](https://img.shields.io/badge/fully--local-100%25-b7791f)
![AI auto](https://img.shields.io/badge/AI%20auto-Windows%20preview-8b94a3)

</div>

StepLens 在你正常操作软件时安静地记录每一次点击，在截图上自动圈出被点中的控件，并生成对应的说明文字。录制结束即可得到一份可直接分发、分步阅读的操作手册。

核心用 **Rust** 编写，桌面壳基于 **Tauri 2 + React**：同一份跨平台核心，启动快、常驻录制时内存占用低。步骤文案还可交给 **可配置的 AI（默认 DeepSeek）** 优化，接口不可用时自动回退本地规则文案。

> 状态：**1.0.0-beta.2 · Beta 版**（桌面端 macOS / Windows 与 Android Beta 版；录制 → 自动圈选 → 编辑 → 导出 HTML/Markdown/Word/PDF 已跑通）
>
> 版本说明：`0.1.0`–`0.9.0` 为**测试版**；`1.0.0-preview.1`–`1.0.0-preview.19` 为**预览版**（`1.0.0-preview.N`）；自 `1.0.0-beta.1` 起进入 **Beta 版**（`1.0.0-beta.N`），当前为 `1.0.0-beta.2`，稳定后发布正式版 `1.0.0`。
>
> 「AI 自动生成教程」为 **Windows 预览**：需配置 AI Key，经用户确认后真实执行并生成文档；macOS 暂不支持。

## 界面截图

<p align="center">
  <img src="docs/screenshots/home.png" alt="StepLens 首页：手动录制 / AI 自动生成双模式工作台" width="49%">
  <img src="docs/screenshots/editor.png" alt="StepLens 编辑器：步骤列表、截图预览与步骤详情" width="49%">
</p>

> 左：首页，手动录制与 AI 自动生成双模式工作台；右：编辑器，步骤列表、截图预览与步骤详情三栏布局。

## 亮点

- **Rust 共享核心，轻量低内存**：文档模型、事件合并、脱敏、导出全在一份跨平台 Rust 里，没有 Electron 级别的常驻开销。
- **控件级自动圈选**：点击即记录，高亮位置来自系统无障碍树/UI Automation 的控件外框，而不是靠 AI 猜坐标。
- **纯本地操作**：录制、截图、脱敏、编排、导出全部留在本机；AI 文案是可选项，默认走规则模板。
- **可配置 AI 文案**：支持 OpenAI 兼容接口（默认预设 DeepSeek），失败自动回退规则文案，不中断。
- **双模式工作台**：手动录制（可用）与 AI 自动生成（Windows 预览，需 AI Key + 确认）在首页清晰分区，并配可收缩插件栏。
- **文档分享**：最近文档卡片在保留「打开」的同时提供「分享」，一键把结构化操作步骤（标题、说明、目标控件、按键与执行提示）复制到剪贴板，便于直接粘贴给任意 agent 按步骤操作。
- **跨平台同构**：macOS 与 Windows 共用同一套前端与核心，平台差异集中在各自的采集适配层。
- **浅色 / 深色主题**：跟随系统或手动切换，界面与编辑器一致适配。
- **可配置的录制悬浮球**：设置 →「悬浮窗」可配置是否显示悬浮球、是否展示录制时长/步骤数、自动贴边开关与等待时长，保存后即时生效并兼容旧版配置。
- **应用内检查更新与网络配置**：设置 →「版本检测」检查更新后自动展示 Release 更新说明；安装版下载更新包时实时显示进度条，下载完成后自动静默安装并重启到新版本（便携版继续提示并跳转 Release 页面）。设置 →「网络配置」支持直连（默认）/ 系统代理 / 手动 HTTP 代理（地址、端口、用户名密码）/ PAC 自动配置脚本，保存即时生效并作用于版本检查与更新下载等网络请求。
- **更丰富的操作识别**：除点击、双击、右键、快捷键、滚动外，录制还能识别复选框/列表/表格多选及状态变化、鼠标拖动或 Ctrl+A 选中的文字内容与位置、Ctrl+滚轮/缩放快捷键的放大缩小，以及滑块/滚动条拖动；结果以结构化「识别详情」保存在步骤中，并进入编辑器详情、AI 文案、导出与文档分享。

## 两种使用方式

### 手动录制（当前可用）

新建文档 → 点击「开始录制」→ 正常操作软件，点击/双击/右键/快捷键/滚动都会被记录并截图；停止后自动圈选控件，进入编辑器改写文案、拖拽排序、打码，最后导出 HTML、Markdown、Word 或 PDF。

- 录制时主窗口收起，展示置顶的录制悬浮球：实时显示已录制时长与已记录步骤数量，短按暂停/继续、长按结束按钮结束录制；悬浮球可拖动，一段时间未使用后自动吸附到屏幕边缘（贴边等待时长可配置）。悬浮球不计入步骤、也不出现在截图中。
- 录制期间自动识别多选（复选框勾选/取消、列表与表格 Ctrl 多选）、选中文字（鼠标拖动或 Ctrl+A，记录选中文本与位置）、放大/缩小（Ctrl+滚轮与缩放快捷键）和滑块/滚动条拖动等交互，生成对应步骤并可在编辑器「识别详情」中查看。
- AI 文案可在录制结束后自动生成，或在编辑器里手动「AI 优化文案」（优化全文 / 在原基础上优化）。

### AI 自动生成（Windows 预览，需配置 AI Key）

在首页切到「AI 自动生成」，描述需求（例如「生成一个 Java 环境配置教程」）。产品会用 LLM 生成操作计划，**列出每一步供你确认**；确认后在 Windows 上真实执行并逐步截图，生成与手动录制一致的文档，可在编辑器中查看、编辑与导出。

- **网页步骤走所选浏览器**：在设置 →「AI 文案」→「浏览器」可选择「内置浏览器」（默认）或「系统默认浏览器」，并实时检测所选方案的控制插件/扩展是否已安装。内置浏览器方案下，计划以 `open_url` 开头后进入网页上下文，后续点击/填写/按键由 StepLens 内置浏览器窗口（WebView）按页面可见文字、占位符或标签执行；支持搜索提交、打开第一条结果等常见页面操作，并自动高亮并截图。系统默认浏览器方案需要安装 StepLens 浏览器控制扩展，未安装时会给出明确提示。
- **本机步骤优先走 computer-use 与 Windows CLI**：计划以 `launch_app` 开头后进入桌面上下文，后续操作按优先级 computer-use（`agent-desktop` CLI）→ Windows CLI（`wincli`）→ 内置 Windows UI Automation 兜底执行——启动程序、按无障碍名称点击/填写、按键与输入。设置 →「屏幕操控」提供两项环境检测（路径/版本或失败原因/缺失提示，可重新检测）。工具按 `STEPLENS_COMPUTER_USE_BIN` / `STEPLENS_WINDOWS_CLI_BIN` → `PATH` → 常见安装位置自动配置。
- 需要先在设置中启用 AI 并填写 API Key（默认 DeepSeek）。
- 下载 / 启动程序等高危动作会在确认弹窗中标注；执行期间请勿操作鼠标键盘。
- **macOS 暂不支持自动执行**（返回明确提示），Linux / 移动端未实现。
- 第三方安装器的 UI 自动化不保证覆盖所有界面；点击依赖控件的可访问名称，部分应用可能失败并给出错误状态。

### QQ 群助手（`apps/qq-bot/`）

- 官方 QQ 机器人在群内只记录不逐条回复普通消息（本地留存有界近期上下文，供被 @ 或私聊时理解指代）；只有被 @ 时才回应，并在收到明确反馈时自动创建 GitHub Issue。
- 产品问题严格依据官网文档（`apps/landing/docs.js` 与 `README.md` 构建的知识库）回答；文档未覆盖时明确说明「文档中暂未找到相关内容」，不编造。
- 五段式人设定义在 `apps/qq-bot/persona.md`（身份 / 语气 / 边界 / 输出格式 / 场景差异），运行时加载并拼接为系统提示词。

### 其他制作方式

- **Agent Skill（`skills/steplens-tutorial/`）**：可安装到任意电脑的 Agent Skill。Agent 采集操作步骤与截图并编写 `tutorial.json` 后，运行 `python scripts/build_tutorial.py tutorial.json --out ./tutorial-output` 即可生成 StepLens 兼容项目、单文件 HTML 与 Markdown 教程；加 `--install-steplens` 可直接装入 StepLens 项目目录。仅依赖 Python 3 标准库。
- **浏览器录制扩展（`apps/browser-extension/`）**：Chrome / Edge 的 Manifest V3 扩展，可录制网页点击、输入、滚动、快捷键与页面跳转，逐步截图并导出含 HTML、Markdown、`shots/` 与 StepLens 兼容项目（`StepLens-project/<id>/document.json` + `shots/`）的教程包。
- 官网可下载压缩包由 `python scripts/package-extras.py` 生成到 `apps/landing/downloads/`（`steplens-skill.zip`、`steplens-browser-extension.zip`）。

### 内置插件（安装版与便携版均可用）

首页侧栏「插件」提供内置插件，可添加 / 移除并持久化到本地配置；点击插件后选择文档即可预览、输出或进入「快速发布」准备流程：

- **CSDN 文章生成**：生成 Markdown 与发布包，勾选确认后一键复制正文并打开 CSDN 编辑器；截图在 `shots/` 中手动上传，由用户在 CSDN 页面确认发布。
- **微信公众号模板生成**：生成内联样式 HTML 与发布包，一键保存并打开本地 HTML 预览，再复制到公众号后台；图片需后台重新上传（JPG/PNG 单张 <1MB），发布由用户手动确认。
- **知乎文章生成 / 掘金文章生成**：一键复制 Markdown 并打开对应编辑器，手动上传截图与发布。
- **PDF 手册导出**：复用内置 PDF 导出，把标注/打码/文字合成进截图。
- **演示大纲生成**：生成按幻灯片分页的 Markdown 大纲（Slides / Marp 可用）。

插件仅在本机处理文档并写出文件（`write_plugin_output` / `open_path` 命令，安装版与便携版均注册），不保存 Cookie/AppSecret、不自动登录、不自动发布、不调用 AI 自动操控/屏幕操控/MCP，因此不会绕过便携版功能限制。各平台官方 API 能力、受限平台替代路径、用户确认与授权环节见 [docs/research/publishing-feasibility.md](docs/research/publishing-feasibility.md)。

## 技术栈

| 层 | 选型 |
|---|---|
| 共享核心 | **Rust**（单 workspace，无 UI 依赖；启动快、常驻内存低） |
| 桌面壳 + UI | **Tauri 2 + React 19 + TypeScript + Vite** |
| macOS 采集 | Swift 助手：ScreenCaptureKit + CGEventTap + Accessibility |
| Windows 采集 | Win32 低级钩子 + UI Automation + GDI 截屏 |
| 存储 | 项目目录内 JSON（`document.json` + `shots/`），便于整目录迁移 |
| 导出 | HTML 分享页 / Markdown / Word（.docx）/ PDF |
| AI | OpenAI 兼容 Provider（**默认 DeepSeek**），未启用或失败回退规则文案 |

## 快速开始

**前置**：Rust、Node.js；macOS 需 Xcode 命令行工具（`swiftc` 构建捕获助手）；Windows 需 WebView2 与 MSVC 构建工具。

```bash
cd apps/desktop
npm install

# 真实桌面应用（Tauri）
npm run tauri dev

# 浏览器 UI 预览（使用 mock，不启动 Rust）
npm run dev        # 打开 http://127.0.0.1:1420
```

测试与构建：

```bash
cargo test -p steplens-core
cargo test -p steplens-desktop --lib
cd apps/desktop && npm run build
```

Windows 打包（NSIS 安装包 + 归档 + 发布 Release）：

```bash
cd apps/desktop && npm run package:win
```

macOS 打包（Universal DMG + 归档 + 校验清单）：

```bash
cd apps/desktop && npm run package:mac
```

数据位置：macOS 为 `~/Library/Application Support/StepLens/`，Windows 为 `%APPDATA%\StepLens\`。

### 全局快捷键（设置 → 全局快捷键）

- 默认快捷键（可在设置页点击录制框修改，保存后立即重新注册生效）：
  - 开始录制：`Ctrl+Shift+F9`
  - 结束录制：`Ctrl+Shift+F10`
  - 新建录制文档：`Ctrl+Shift+F8`
  - 新建 AI 文档：`Ctrl+Shift+F7`
  - 显示/隐藏主窗口：`Ctrl+Shift+F11`
  - 屏幕标注：`Ctrl+Shift+F6`
- 行为说明：开始录制仅在编辑器中生效，未打开文档时提示先新建或打开；结束录制在录制中停止并保存，否则忽略；新建录制文档在任意页面创建「未命名文档」并进入编辑器；新建 AI 文档回到主页切换到「AI 自动生成」模式并聚焦需求输入框；显示/隐藏主窗口按当前可见性隐藏或显示并聚焦；屏幕标注仅在录制中生效，截取当前屏幕进入标注编辑（画笔 / 矩形 / 圆形），保存后作为当前文档的新步骤；录制进行中触发新建类快捷键会提示先结束录制。
- 旧版 `settings.json` 缺失新增快捷键字段时自动补齐默认值；各快捷键组合冲突时（前端与后端注册前均校验）会给出明确冲突提示且不会覆盖保存。

### 智能窗口截图与窗口切换记录（Windows）

- 截屏前根据操作点/前台窗口智能解析目标窗口：操作发生在单个应用窗口（包括 StepLens 内置浏览器）时，只截取该窗口区域并记录窗口标题与应用名；目标为桌面（无可归属应用窗口）时才截取整个显示器。
- 当操作从一个应用窗口切换到另一个窗口（或从桌面进入应用窗口）时，自动在对应步骤前插入「切换到〈窗口标题〉」步骤，写明来源与目标窗口标题/应用名，并单独截取切换后的目标窗口。
- 启动应用后会等待目标窗口切换到前台，确保窗口切换步骤与后续操作截图正确关联。
- 该机制同时用于 AI 自动生成/自动执行的逐步截图，以及 MCP `sl_screenshot`（返回 `scope: "window" | "desktop"` 与窗口元数据）。

### 屏幕操控工具快速安装与 MCP 服务（设置 → 屏幕操控）

- **快速安装与自动配置**：环境检测到 computer-use（agent-desktop）或 Windows CLI（wincli）缺失/不可用时，可在检测卡片内点击「快速安装并自动配置」：
  - computer-use：优先通过 npm 安装 `agent-desktop`，或将 npm registry 的 tarball 下载解压出 Windows 可执行文件，安装到 `%APPDATA%\StepLens\tools\agent-desktop\`。
  - Windows CLI：官方 Release 不包含 wincli，按其官方方式安装 .NET 10 SDK 并从源码 `dotnet publish` 构建到 `%APPDATA%\StepLens\tools\wincli\`（支持通过 `STEPLENS_WINCLI_BIN_ARCHIVE_URL` 指定包含 `wincli.exe` 的压缩包镜像）。
  - 安装过程在设置页实时展示阶段、百分比、进度消息与失败原因；成功后自动写入 `tools.json`、用户环境变量（`STEPLENS_COMPUTER_USE_BIN` / `STEPLENS_WINDOWS_CLI_BIN`）并把工具目录追加到用户 PATH。
- **MCP 服务**：在「屏幕操控」页下方可启动/停止 StepLens 内置的 HTTP MCP 服务（默认 `http://127.0.0.1:18756/mcp`，仅监听本机回环地址），查看运行状态与可用工具，并一键复制连接配置：
  ```json
  { "mcpServers": { "stepslens": { "type": "http", "url": "http://127.0.0.1:18756/mcp" } } }
  ```
  提供 `sl_status`、`sl_screenshot`、`sl_launch_app`、`sl_click_element`、`sl_set_value`、`sl_type_text`、`sl_press_keys`、`sl_wait` 工具，其他 agent 可经 MCP 截图并协同操控本机屏幕与软件。

### 版本检测

- **安装版**：点击「检查更新」访问 GitHub Releases，展示当前版本、最新版本与是否有更新；发现新版本时展示更新说明，下载对应安装包后校验文件大小与 `SHA256SUMS.txt` 中的 SHA256，校验通过才启动安装程序。
- **便携版**：点击「检查更新」进行只读版本检查，展示最新版本、更新说明与 Windows 便携版资产下载链接，点击「下载便携版」在浏览器打开下载；不自动下载安装，替换 exe 即可升级，数据保存在 exe 同级的 `StepLensData/`。
- **便携版功能范围**：保留手动录制、编辑导出、内置插件与可选 AI 文案；不包含「AI 自动生成 / 自动操控」、屏幕操控环境检测/工具与 MCP 服务（通过独立构建变体 `--features portable` + 前端 `VITE_PORTABLE_BUILD=1` 排除）；安装版保持完整功能。
- **数据目录**：安装版默认位于 `%APPDATA%\StepLens`，便携版默认位于 exe 同级 `StepLensData/`（可用 `STEPLENS_DATA_DIR` 覆盖），两版本的数据、设置、插件配置与 WebView 数据目录相互隔离。可在「设置 → 数据与存储」中校验并选择新的数据目录，支持同时迁移项目、设置、插件与工具数据（旧目录数据保留，重启后生效；WebView 缓存不迁移并在新目录重新生成）。
- **首次进入引导**：首次启动展示分步引导页（欢迎与运行形态、录制权限、全局快捷键录制、数据目录说明、AI 文案），完成或跳过后写入 `settings.json` 不再重复弹出，可在「设置 → 关于 → 重新查看引导」中再次打开。
- 运行形态通过可执行文件名（`portable`）、安装目录及 NSIS 安装钩子写入的 `install-mode.txt` 标记区分；NSIS 安装版支持自定义安装目录。
- 可通过环境变量 `STEPLENS_UPDATE_RELEASES_URL` 覆盖版本信息接口（默认 GitHub Releases API）。

## 已知限制

- 「AI 自动生成」仅在 Windows 预览可用：需配置 AI Key，且执行前必须确认；macOS 暂不支持。网页步骤依赖所选浏览器的页面文字匹配或控制扩展，本机步骤依赖 computer-use / Windows CLI 工具及控件可访问名称，第三方安装器/自绘界面可能自动化失败。
- GDI 截屏对部分硬件加速/独占全屏窗口可能黑屏。
- 浏览器内部的控件树（AX / UIA）通常不完整，圈选可能退化为窗口级。
- 悬浮窗截图排除依赖较新的 Windows 版本；更早系统仅保证点击不计入步骤。
- Windows 安装包未做代码签名，首次运行可能触发 SmartScreen 提示；macOS 产物使用本地自签名、未做 Apple 公证，首次打开需在「系统设置 → 隐私与安全性」中允许。

## 文档

- [技术选型](docs/adr/0001-tech-stack.md)
- [文档数据模型](docs/adr/0002-document-model.md)
- [macOS 捕获助手方案](docs/adr/0003-macos-capture-helper.md)
- [更新日志](CHANGELOG.md)

## License

本项目基于 [MIT License](LICENSE) 开源，Copyright © 2026 Stone-People-Like。

## 内部简称

`SL` — StepLens。
