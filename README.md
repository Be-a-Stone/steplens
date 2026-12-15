<div align="center">

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/stepslens-logo-horizontal-dark.png">
    <img src="assets/brand/stepslens-logo-horizontal-light.png" alt="StepLens · easy" height="96">
  </picture>
</p>

**在真实操作中，自动产出图文并茂的分步文档。**

![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Android-1b7568)
![Core](https://img.shields.io/badge/core-Rust-1b7568?logo=rust&logoColor=white)
![Shell](https://img.shields.io/badge/shell-Tauri%202-24C8DB?logo=tauri&logoColor=white)
![UI](https://img.shields.io/badge/UI-React%2019-2f72a8?logo=react&logoColor=white)
![Local first](https://img.shields.io/badge/local--first-100%25-b7791f)
![AI auto](https://img.shields.io/badge/AI%20auto-Windows%20preview-8b94a3)

</div>

StepLens 在你正常操作软件时安静地记录每一次点击，在截图上自动圈出被点中的控件，并生成对应的说明文字。录制结束即可得到一份可直接分发、分步阅读的操作手册。

核心用 **Rust** 编写，桌面壳基于 **Tauri 2 + React**：同一份跨平台核心，启动快、常驻录制时内存占用低。步骤文案还可交给**可配置的 AI（默认 DeepSeek）**优化，接口不可用时自动回退本地规则文案。

> 状态：**1.0.0-preview.4 · 预览版**（桌面端 macOS / Windows 与 Android 预览版；录制 → 自动圈选 → 编辑 → 导出 HTML/Markdown/Word/PDF 已跑通）
> 版本说明：`0.1.0`–`0.9.0` 为**测试版**；自 `1.0.0-preview.1` 起进入**预览版**（`1.0.0-preview.N`），当前为 `1.0.0-preview.4`，稳定后发布正式版 `1.0.0`。
> 「AI 自动生成教程」为 **Windows 预览**：需配置 AI Key，经用户确认后真实执行并生成文档；macOS 暂不支持。

---

## ✨ 亮点

- **Rust 共享核心，轻量低内存**：文档模型、事件合并、脱敏、导出全在一份跨平台 Rust 里，没有 Electron 级别的常驻开销。
- **控件级自动圈选**：点击即记录，高亮位置来自系统无障碍树/UI Automation 的控件外框，而不是靠 AI 猜坐标。
- **本地优先**：录制、截图、脱敏、编排、导出全部留在本机；AI 文案是可选项，默认走规则模板。
- **可配置 AI 文案**：支持 OpenAI 兼容接口（默认预设 DeepSeek），失败自动回退规则文案，不中断。
- **双模式工作台**：手动录制（可用）与 AI 自动生成（Windows 预览，需 AI Key + 确认）在首页清晰分区，并配可收缩插件栏。
- **跨平台同构**：macOS 与 Windows 共用同一套前端与核心，平台差异集中在各自的采集适配层。
- **浅色 / 深色主题**：跟随系统或手动切换，界面与编辑器一致适配。

## 🖼 界面示意

> 布局示意，非真实截图。

```text
┌───────────┬──────────────────┬──────────────────────────────────────┐
│ StepLens  │ 新建文档           │       录制你的操作，自动成文             │
│───────────│──────────────────│                                      │
│ 插件  ⌄    │ 我的文档           │   [手动录制]   [AI 自动生成 · 预览]      │
│ · 公众号   │ · 如何导出月度报表  │                                      │
│ + 添加插件 │ · …               │   [ 描述要录制的操作，或输入标题…     ]  │
│───────────│                  │   [ + 新建文档 ]                       │
│ ✓ 权限  ⚙ │                  │   最近文档  ▢   ▢   ▢                 │
└───────────┴──────────────────┴──────────────────────────────────────┘
```

## 🚀 两种使用方式

### ① 手动录制（当前可用）

新建文档 → 点击「开始录制」→ 正常操作软件，点击/双击/右键/快捷键/滚动都会被记录并截图；停止后自动圈选控件，进入编辑器改写文案、拖拽排序、打码，最后导出 HTML 分享页或 Markdown。

- 录制时主窗口收起，展示置顶的录制悬浮窗（状态 + 停止），该悬浮窗不计入步骤、也不出现在截图中。
- AI 文案可在录制结束后自动生成，或在编辑器里手动「AI 优化文案」（优化全文 / 在原基础上优化）。

### ② AI 自动生成（Windows 预览，可用；需配置 AI Key）

在首页切到「AI 自动生成」，描述需求（例如「生成一个 Java 环境配置教程」）。产品会用 LLM 生成操作计划，**列出每一步供你确认**；确认后在 Windows 上真实执行（打开页面、点击控件、输入、按需下载等）并逐步截图，生成与手动录制一致的文档，可在编辑器中查看、编辑与导出。

- 需要先在设置中启用 AI 并填写 API Key（默认 DeepSeek）。
- 下载 / 启动程序等高危动作会在确认弹窗中标注；执行期间请勿操作鼠标键盘。
- **macOS 暂不支持自动执行**（返回明确提示），Linux / 移动端未实现。
- 第三方安装器的 UI 自动化不保证覆盖所有界面；点击依赖控件的可访问名称，部分应用可能失败并给出错误状态。

## 🧱 技术栈

| 层 | 选型 |
|---|---|
| 共享核心 | **Rust**（单 workspace，无 UI 依赖；启动快、常驻内存低） |
| 桌面壳 + UI | **Tauri 2 + React 19 + TypeScript + Vite** |
| macOS 采集 | Swift 助手：ScreenCaptureKit + CGEventTap + Accessibility |
| Windows 采集 | Win32 低级钩子 + UI Automation + GDI 截屏 |
| 存储 | 项目目录内 JSON（`document.json` + `shots/`），便于整目录迁移 |
| 导出 | HTML 分享页 / Markdown；PDF、docx 规划中 |
| AI | OpenAI 兼容 Provider（**默认 DeepSeek**），未启用或失败回退规则文案 |

## 🏗 架构概览

```text
┌──────────────────────────────────────────────┐
│ UI        React + Vite（Tauri WebView）        │
├──────────────────────────────────────────────┤
│ 应用层     录制控制 / 编辑器 / 设置 / 导出       │
├──────────────────────────────────────────────┤
│ 核心层 Rust（100% 跨平台，禁止平台 API）          │
│   domain · events · privacy · ai · storage · export │
├──────────────────────────────────────────────┤
│ 平台层     capture/macos  ·  capture/windows    │
└──────────────────────────────────────────────┘
```

平台专属能力（捕获、输入钩子、无障碍/UI Automation）全部隔离在 `capture/<platform>` 中，核心与 UI 保持平台无关。

## 🛠 快速开始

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

数据位置：macOS 为 `~/Library/Application Support/StepLens/`，Windows 为 `%APPDATA%\StepLens\`。

## 🗺 路线图与状态

| 能力 | 状态 |
|---|---|
| 录制 → 自动圈选 → 编辑 → 导出 HTML / Markdown | ✅ 可用 |
| Windows 端录制（钩子 / UIA / 截屏） | ✅ 可用 |
| AI 文案（默认 DeepSeek，失败回退规则文案） | ✅ 可用 |
| 双模式入口 / 可收缩插件栏 / 浅深主题 | ✅ 可用（插件为 UI 占位） |
| **AI 自动生成教程（自动操控 / 下载 / 端到端）** | 🧪 **Windows 预览**（需 Key + 确认）；macOS 规划中 |
| PDF、docx 导出 | 🧭 规划中 |
| 多步合并、大文档虚拟列表 | 🧭 规划中 |
| Android 轻量端 | 🧭 规划中 |

## ⚠️ 已知限制

- 「AI 自动生成」仅在 Windows 预览可用：需配置 AI Key，且执行前必须确认；macOS 暂不支持，部分安装器/自绘界面可能自动化失败。
- GDI 截屏对部分硬件加速/独占全屏窗口可能黑屏。
- 浏览器内部的控件树（AX / UIA）通常不完整，圈选可能退化为窗口级。
- 悬浮窗截图排除依赖较新的 Windows 版本；更早系统仅保证点击不计入步骤。
- 安装包未做代码签名，首次运行可能触发 SmartScreen 提示。

## 📚 文档

- [技术选型](docs/adr/0001-tech-stack.md)
- [文档数据模型](docs/adr/0002-document-model.md)
- [macOS 捕获助手方案](docs/adr/0003-macos-capture-helper.md)
- [更新日志](CHANGELOG.md)

## License

本项目基于 [MIT License](LICENSE) 开源，Copyright © 2026 Stone-People-Like。

## 内部简称

`SL` — StepLens。
