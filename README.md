# StepLens

**在真实操作中，自动产出图文并茂的分步操作文档。**

StepLens 在你正常操作软件时安静地记录每一次点击，在截图上自动圈出被点中的控件，并生成对应的说明文字。录制结束即可得到一份可直接分发、分步阅读的操作手册。

核心用 **Rust** 编写，桌面壳基于 **Tauri 2 + React**：同一份跨平台核心，启动快、常驻录制时内存占用低。步骤文案还可交给**可配置的 AI（默认 DeepSeek）**优化，接口不可用时自动回退本地规则文案。

> 状态：**macOS 端 MVP 可运行**（录制 → 自动圈选 → 编辑 → 导出 HTML/Markdown 已跑通）

---

## 为什么做这个东西

现有工具分两类，各有明显缺口：

- **Scribe / Tango / Guidde** 类产品体验成熟，但全部是云端 SaaS——截图必须先上传。金融、政企、医院、涉密单位直接禁用。
- **Snagit / CleanShot / Snipaste** 类工具截图标注很强，但它们不监听操作事件，步骤只能靠人手一张张抓、自己码字。

StepLens 的定位：**默认全本地、买断制、控件级自动圈选**。录制、脱敏、编排、导出全部留在本机；**核心用 Rust 实现，轻量、低内存、启动快**。AI 说明可选本地模型或自带 Key 的云端点（默认预设 DeepSeek，调用失败自动回退规则文案）。

---

## 目标平台

| 平台 | 定位 | 状态 |
|---|---|---|
| macOS 13+ | 首发主战场，全量功能 | 开发中 |
| Windows 10/11 | 第二端，复用 Rust 核心 | 规划中 |
| Android 8+ | 轻量端（录屏 + 无障碍打点） | 规划中 |
| Linux (X11) | 低成本适配 | 预留 |
| iOS | 仅查看/播放，不承诺自动录制 | 明确不支持录制 |

---

## 技术栈

| 层 | 选型 |
|---|---|
| 共享核心 | Rust（单 workspace，无 UI 依赖；**启动快、常驻内存低**） |
| 桌面壳 + UI | Tauri 2 + React 19 + TypeScript + Vite |
| macOS 原生能力 | Rust 直接调用 `objc2`（ScreenCaptureKit / CoreGraphics / ApplicationServices / Accessibility） |
| 存储 | SQLite（`rusqlite`），文档格式为带版本号的 JSON |
| 导出 | Typst（PDF）+ Markdown/HTML 模板，后续 `docx-rs` |
| AI | 可配置 Provider（OpenAI 兼容，**默认 DeepSeek**）；未启用或调用失败时回退规则文案 |

选择依据见 [`docs/adr/0001-tech-stack.md`](docs/adr/0001-tech-stack.md)。

**为什么不是纯 Swift 原生**：编辑器和"导出 HTML 分享页"用 Web 渲染几乎零成本，而产品真正的价值在捕获/事件/标注引擎——把这部分写成 Rust 才能让 Windows 和 Android 直接复用。纯 Swift 会把三端复用彻底堵死。

---

## 架构

```
┌──────────────────────────────────────────────┐
│ UI          React + Vite (Tauri WebView)      │
├──────────────────────────────────────────────┤
│ 应用层       录制控制 / 编辑器 / 导出向导 / 权限引导  │
├──────────────────────────────────────────────┤
│ 核心层 Rust（100% 跨平台，禁止出现平台 API）        │
│   domain      Project / Step / Capture / Annotation │
│   events      InputEvent schema + 步骤合并引擎       │
│   privacy     密码框 / 证件号 / 强制遮罩规则          │
│   ai          Provider 抽象 + 批量调度 + JSON schema │
│   export      PDF / Markdown / HTML               │
├──────────────────────────────────────────────┤
│ 平台层 macOS  capture / input hook / a11y tree / 权限 │
├──────────────────────────────────────────────┤
│ 服务端（后续）  账号 / 分享 / 协作 / 模板市场          │
└──────────────────────────────────────────────┘
```

核心设计约束：

1. **坐标统一**：所有几何数据使用虚拟屏幕的物理像素，避免 Retina 缩放与多屏偏移导致高亮框错位。
2. **AI 不定位**：高亮位置来自系统控件的 `bounds`，AI 只负责文案。AI 不可用时产品仍然正确。
3. **事件驱动截帧**：不做连续录屏，只在点击/焦点变化时抓当前帧。

---

## 目录结构

```
steplens/
├── Cargo.toml               # Rust workspace 根
├── core/                    # Rust 核心库（跨平台，无平台 API）
│   └── src/
│       ├── domain.rs        # 项目 / 步骤 / 标注 / 坐标模型
│       ├── events/          # RawClick 归一化、步骤合并、schema 迁移
│       ├── privacy.rs       # 快捷键 / 密码框脱敏规则
│       ├── ai/              # 文案生成 Provider（当前规则实现）
│       ├── storage.rs       # 项目目录、原子写入、截图读写
│       └── export/          # Markdown / HTML 分享页
├── apps/
│   └── desktop/             # Tauri 2 桌面应用
│       ├── src/             # React 前端（列表 / 编辑器 / 截图画布）
│       └── src-tauri/
│           ├── src/         # Rust 壳：命令层、捕获进程管理、托盘
│           └── helper/      # Swift 捕获助手（见 ADR 0003）
└── docs/
    ├── adr/                 # 架构决策记录
    └── spikes/              # 技术验证结论
```

### 数据位置

项目数据保存在 `~/Library/Application Support/StepLens/projects/<id>/`，每个项目一个
`document.json` 加一个 `shots/` 目录，便于整目录打包与迁移。

---

## 开发环境

### 已确认可用（本机现状）

```
macOS 15.7.7 (arm64) · Rust 1.99.1 · Node 26.4.0 · npm 11.17.0 · Swift 6.1.2
```

### 前置依赖

- **Xcode 命令行工具**：`swiftc` 用于构建 macOS 捕获助手。若只有完整的 App Store 版
  Xcode，请先 `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`。
- **Tauri CLI**：随 `npm install` 装在 `apps/desktop/node_modules`，无需全局安装。

### 本地运行

```bash
cd apps/desktop
npm install
npm run tauri dev        # 开发模式，带热更新
```

首次启动后，应用会在首页检测三项系统权限，并给出逐项「去开启」与「一键请求授权」。

### 打包

```bash
bash scripts/setup-signing.sh   # 一次性：创建稳定签名身份（避免重建后权限失效）
cd apps/desktop
npm run release                 # patch 版本 +1，然后打包 .app / .dmg
```

版本号在根 `Cargo.toml`（workspace）、`apps/desktop/package.json`、
`apps/desktop/src-tauri/tauri.conf.json` 三处保持一致；`npm run release` 会先执行
`scripts/version.sh bump patch` 再打包，版本体现在 `.app/.dmg` 文件名与 `Info.plist`。

> 关于签名：默认 ad-hoc 签名的 designated requirement 绑定 CDHash，重建即变，
> 会让系统设置里已授予的权限失效（表现为"明明开了却报无权限"）。运行
> `scripts/setup-signing.sh` 后会改用本地自签名证书签名，DR 基于证书根哈希、跨重建稳定，
> 权限因此可以保留。首次切换身份需在系统设置重新授权一次，之后不再反复丢失。

### 测试

```bash
cargo test -p steplens-core    # 文档模型、步骤合并、导出的单元测试
```

---

## 权限

macOS 平台层需要三项系统授权，首次启动时引导用户逐项开启：

| 权限 | 系统设置路径 | 用途 |
|---|---|---|
| 屏幕录制 Screen Recording | 隐私与安全性 → 屏幕录制 | ScreenCaptureKit 截取窗口 |
| 辅助功能 Accessibility | 隐私与安全性 → 辅助功能 | 读取被点控件的名称与外框 |
| 输入监控 Input Monitoring | 隐私与安全性 → 输入监控 | CGEventTap 监听点击与快捷键 |

> 授权后需重启应用才生效。企业 MDM 环境下可能被策略拦截，需在设置页给出明确诊断信息。

---

## 里程碑

- [x] 市场调研与技术选型
- [x] **M1 · 捕获链路打通**：点击 → 截图 → 取得控件 `bounds` → 生成带高亮的步骤
- [x] **M2（MVP 子集）**：步骤列表、上下移动、隐藏、删除、标题/说明改写
- [x] **M3（MVP 子集）**：Markdown / HTML 分享页导出
- [x] M5（MVP 子集）· 密码框自动遮罩 + 手动打码
- [ ] **M2 剩余**：多步合并、拖拽排序、大文档虚拟列表
- [ ] **M3 剩余**：PDF（Typst）、docx
- [ ] M4 · AI 说明生成（本地模型 + BYOK）
- [ ] M5 剩余 · 证件号 / 银行卡规则、整窗敏感区自动检测
- [ ] M6 · Windows 端
- [ ] M7 · Android 轻量端

---

## 已知风险

| 风险 | 状态 |
|---|---|
| macOS 三权限串联能否在本机跑通 | 待验证（Spike 1） |
| Retina + 多屏下的坐标一致性 | 待验证（Spike 2） |
| 浏览器内部控件拿不到 AX 树，需视觉降级 | 已知，方案已留 |
| 步骤自动切分质量决定产品成败 | 最大不确定项 |

---

## 已经能做什么（MVP）

1. 新建文档 → 点「开始录制」→ 正常操作任意软件，点击/双击/右键/快捷键/滚动都会记录并截图。
2. 每个步骤自动生成标题与说明、自动用红框圈出被点中的控件（来自无障碍树）。
3. 编辑器里可改文案、框选手动标注、打码遮挡、上下移动/隐藏/删除步骤。
4. 一键导出：**HTML 分享页**（自包含、可直接发给同事）或 **Markdown**，截图随目录一起带走。

## 已知限制（MVP）

- 浏览器内部控件拿不到 AX 树时，圈选会退化（见 ADR 0003）。
- 菜单类点击的"点击前帧"偶有抓不到的情况，该步骤会标记为当前帧。
- 快捷键目前记录到步骤，但 `⌘` 类全局热键停止录制尚未接入（用托盘 / 按钮停止）。

## 文档

- [技术选型决策](docs/adr/0001-tech-stack.md)
- [文档数据模型](docs/adr/0002-document-model.md)
- [macOS 捕获助手方案](docs/adr/0003-macos-capture-helper.md)

## License

私有项目，未授权。

## 内部简称

`SL` — StepLens。