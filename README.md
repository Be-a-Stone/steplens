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

StepLens 在你正常操作软件时自动记录点击、快捷键与滚动，在截图上圈出被操作的控件并生成说明，最终形成可直接分发的分步图文文档。核心使用 **Rust**，桌面端基于 **Tauri 2 + React**；默认纯本地运行，AI 文案为可选项。

> 状态：**1.0.0-beta.2 · Beta 版** · 支持 Windows / macOS / Android。`0.1.0`–`0.9.0` 为测试版，`1.0.0-preview.N` 为预览版，`1.0.0-beta.N` 为 Beta 版（当前 `1.0.0-beta.2`）。
>
> 「AI 自动生成」为 **Windows 预览**：需配置 AI Key 并确认计划后执行。

## 界面截图

<p align="center">
  <img src="docs/screenshots/home.png" alt="StepLens 首页：手动录制 / AI 自动生成双模式工作台" width="49%">
  <img src="docs/screenshots/editor.png" alt="StepLens 编辑器：步骤列表、截图预览与步骤详情" width="49%">
</p>

## 核心功能

- **自动录制与控件圈选**：记录点击、双击、右键、快捷键、滚动，以及多选、选中文字、缩放与拖动；圈选位置来自系统无障碍 / UI Automation 控件外框。
- **本地优先**：文档是本地文件夹（`document.json` + `shots/`），可整目录迁移；AI 文案可关闭，调用失败时回退规则文案。
- **编辑与多格式导出**：支持改写标题说明、框选打码、文字标注、步骤排序/隐藏；导出 HTML、Markdown、Word（.docx）与 PDF。
- **跨平台**：Windows 与 macOS 桌面端共用前端与 Rust 核心；Android Beta 版支持无障碍 + MediaProjection 屏幕录制、文档浏览编辑与快速发送。
- **可选 AI**：兼容 OpenAI 接口（默认 DeepSeek），支持录制后自动生成或编辑器内「AI 优化文案」；安装版 Windows 预览支持 AI 自动生成。
- **插件与扩展**：内置 CSDN、微信公众号、知乎、掘金、PDF 手册、演示大纲插件；另提供 Agent Skill 与 Chrome / Edge 浏览器录制扩展。

## 使用方式

### 手动录制

新建文档 → 点击「开始录制」→ 正常操作软件 → 停止录制 → 在编辑器中调整文案与标注 → 导出。

- 录制时主窗口收起并显示置顶悬浮球：显示时长与步骤数，支持拖动、自动贴边、短按暂停/继续、长按结束。
- 支持全局快捷键开始/结束录制、新建文档、显示/隐藏窗口与屏幕标注（录制中截屏标注并加入步骤）。
- 录制期间可识别多选、选中文字、缩放与拖动，识别结果保存为步骤「识别详情」。

### AI 自动生成（Windows 预览）

在首页切换到「AI 自动生成」，描述教程需求；LLM 生成操作计划并逐步列出供确认，确认后在 Windows 上执行并截图成文，可继续在编辑器中编辑与导出。

- 网页步骤可选内置浏览器（默认）或系统默认浏览器（需安装 StepLens 浏览器控制扩展）。
- 本机步骤按 computer-use（`agent-desktop`）→ Windows CLI（`wincli`）→ 内置 Windows UI Automation 依次兜底。
- 需先在设置 →「AI 文案」启用 AI 并配置 API Key；下载、启动程序等高风险动作会在确认时标注。

### 其他方式

- **QQ 群助手（`apps/qq-bot/`）**：群内仅被 @ 时回复，依据官网文档知识库回答产品问题；群反馈可自动创建 GitHub Issue。
- **Agent Skill（`skills/steplens-tutorial/`）**：安装到任意电脑的 Agent Skill，仅依赖 Python 3；采集步骤与截图后生成 `tutorial.json`，运行 `python scripts/build_tutorial.py tutorial.json --out ./tutorial-output` 生成 StepLens 兼容项目、HTML 与 Markdown 教程。
- **浏览器录制扩展（`apps/browser-extension/`）**：Chrome / Edge Manifest V3 扩展，记录网页点击、输入、滚动、快捷键与页面跳转并截图，导出 HTML、Markdown、`shots/` 与 StepLens 兼容项目。
- 官网扩展压缩包由 `python scripts/package-extras.py` 生成到 `apps/landing/downloads/`。

### 内置插件

首页侧栏「插件」支持添加/移除并持久化到本地配置，选择文档后可预览、生成发布包或打开平台编辑器：

- **CSDN / 知乎 / 掘金**：生成对应平台 Markdown 与截图发布包，确认后复制正文并打开编辑器，由用户登录、上传截图并手动发布。
- **微信公众号**：生成内联样式 HTML 与本地预览，复制到公众号后台；图片需在后台重新上传（JPG/PNG，单张 <1MB）。
- **PDF 手册 / 演示大纲**：复用 PDF 导出或生成按页分隔的 Markdown 大纲。

插件仅在本机处理文件，不保存 Cookie / AppSecret，不自动登录、不调用未授权接口自动发布，也不依赖 AI 自动操控。

## 技术栈

| 层 | 选型 |
|---|---|
| 共享核心 | **Rust**（单 workspace，无 UI 依赖） |
| 桌面壳 + UI | **Tauri 2 + React 19 + TypeScript + Vite** |
| macOS 采集 | Swift 助手：ScreenCaptureKit + CGEventTap + Accessibility |
| Windows 采集 | Win32 低级钩子 + UI Automation + GDI 截屏 |
| 存储 | 项目目录内 JSON（`document.json` + `shots/`） |
| 导出 | HTML / Markdown / Word（.docx）/ PDF |
| AI | OpenAI 兼容接口（默认 DeepSeek），失败回退规则文案 |

## 快速开始

**前置**：Rust、Node.js；macOS 需 Xcode 命令行工具（`swiftc` 构建捕获助手）；Windows 需 WebView2 与 MSVC 构建工具。

```bash
cd apps/desktop
npm install

# 桌面应用（Tauri）
npm run tauri dev

# 浏览器 UI 预览（mock 数据，不启动 Rust）
npm run dev
```

测试与构建：

```bash
cargo test -p steplens-core
cargo test -p steplens-desktop --lib
cd apps/desktop && npm run build
```

打包：

```bash
cd apps/desktop && npm run package:win   # Windows NSIS 安装包 + 便携版
cd apps/desktop && npm run package:mac   # macOS Universal DMG
```

数据位置：Windows 安装版 `%APPDATA%\StepLens\`，便携版为 exe 同级 `StepLensData/`；macOS 为 `~/Library/Application Support/StepLens/`。可在「设置 → 数据与存储」中更改并迁移数据。

## 默认快捷键

在「设置 → 全局快捷键」点击录制框可自定义，保存后立即生效；冲突或无效组合会给出提示。

| 功能 | 默认快捷键 |
|---|---|
| 开始录制 | `Ctrl+Shift+F9` |
| 结束录制 | `Ctrl+Shift+F10` |
| 新建录制文档 | `Ctrl+Shift+F8` |
| 新建 AI 文档 | `Ctrl+Shift+F7` |
| 显示/隐藏主窗口 | `Ctrl+Shift+F11` |
| 屏幕标注 | `Ctrl+Shift+F6` |

## 进阶能力

- **智能窗口截图（Windows）**：按操作点/前台窗口解析目标窗口，单窗口操作只截该窗口并记录窗口标题与应用名；窗口切换时自动插入切换步骤；同样用于 AI 自动执行与 MCP 截图。
- **屏幕操控工具（Windows 安装版）**：设置 →「屏幕操控」可检测并快速安装 `agent-desktop` 与 `wincli` 到 `%APPDATA%\StepLens\tools\`，写入 `tools.json` 并配置环境变量与 PATH。
- **MCP 服务（Windows 安装版）**：设置 →「屏幕操控」可启动本机 HTTP MCP 服务 `http://127.0.0.1:18756/mcp`（仅监听回环地址）：
  ```json
  { "mcpServers": { "stepslens": { "type": "http", "url": "http://127.0.0.1:18756/mcp" } } }
  ```
  提供 `sl_status`、`sl_screenshot`、`sl_launch_app`、`sl_click_element`、`sl_set_value`、`sl_type_text`、`sl_press_keys`、`sl_wait`。
- **版本检测**：安装版检查更新、展示更新说明，下载安装包后校验文件大小与 `SHA256SUMS.txt` 再安装；便携版仅只读检查并提供 Windows 便携版下载链接。
- **数据与引导**：首次启动提供分步引导；设置 →「数据与存储」可查看、校验并迁移数据目录；设置 →「关于」可复制诊断信息。

## 已知限制

- 「AI 自动生成」仅 Windows 预览可用，macOS / 移动端不支持；第三方或自绘界面自动化可能失败。
- GDI 截屏对部分硬件加速/独占全屏窗口可能黑屏；浏览器控件树不完整时圈选可能退化为窗口级。
- 悬浮窗截图排除依赖较新的 Windows 版本。
- Windows 安装包未做代码签名，首次运行可能触发 SmartScreen 提示；macOS 产物为本地自签名、未公证，首次打开需在系统设置中允许。

## 文档

- [技术选型](docs/adr/0001-tech-stack.md)
- [文档数据模型](docs/adr/0002-document-model.md)
- [macOS 捕获助手方案](docs/adr/0003-macos-capture-helper.md)
- [更新日志](CHANGELOG.md)

## License

本项目基于 [MIT License](LICENSE) 开源，Copyright © 2026 Stone-People-Like。
