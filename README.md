# StepLens

**在真实操作中，自动产出图文并茂的分步操作文档。**

StepLens 在你正常操作软件时安静地记录每一次点击，在截图上自动圈出被点中的控件，并生成对应的说明文字。录制结束即可得到一份可直接分发、分步阅读的操作手册。

> 状态：**macOS 端开发中（MVP 未发布）**

---

## 为什么做这个东西

现有工具分两类，各有明显缺口：

- **Scribe / Tango / Guidde** 类产品体验成熟，但全部是云端 SaaS——截图必须先上传。金融、政企、医院、涉密单位直接禁用。
- **Snagit / CleanShot / Snipaste** 类工具截图标注很强，但它们不监听操作事件，步骤只能靠人手一张张抓、自己码字。

StepLens 的定位：**默认全本地、买断制、控件级自动圈选**。录制、脱敏、编排、导出全部留在本机，AI 说明可选本地模型或自带 Key 的云端点。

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
| 共享核心 | Rust（单 workspace，无 UI 依赖） |
| 桌面壳 + UI | Tauri 2 + React 19 + TypeScript + Vite |
| macOS 原生能力 | Rust 直接调用 `objc2`（ScreenCaptureKit / CoreGraphics / ApplicationServices / Accessibility） |
| 存储 | SQLite（`rusqlite`），文档格式为带版本号的 JSON |
| 导出 | Typst（PDF）+ Markdown/HTML 模板，后续 `docx-rs` |
| AI | Provider 抽象：规则模板 → 本地小模型 → 云端 Vision LLM（BYOK） |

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
├── core/                    # Rust 核心库（跨平台）
│   └── src/
│       ├── domain/          # 项目 / 步骤 / 标注 数据模型
│       ├── events/          # InputEvent 归一化 + 步骤合并
│       ├── privacy/         # 脱敏规则
│       ├── ai/              # 说明文字生成
│       └── export/          # 文档导出
├── apps/
│   └── desktop/             # Tauri 2 桌面应用
│       ├── src/             # React 前端
│       └── src-tauri/       # Rust 壳 + macOS 平台适配
└── docs/
    ├── adr/                 # 架构决策记录
    └── spikes/              # 技术验证结论
```

---

## 开发环境

### 已确认可用（本机现状）

```
macOS 15.7.7 (arm64) · Rust 1.99.1 · Node 26.4.0 · npm 11.17.0 · Swift 6.1.2
```

### 前置依赖

```bash
# 1. 完整 Xcode（当前只有 Command Line Tools，Tauri 打包与 ScreenCaptureKit 链接需要完整 Xcode）
#    从 App Store 安装后：
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -license accept

# 2. Tauri CLI
npm install -g @tauri-apps/cli@^2
# 或 cargo install tauri-cli --version "^2"
```

### 本地运行

```bash
cd apps/desktop
npm install
npm run tauri dev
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
- [ ] **M1 · 捕获链路打通**：点击 → 截图 → 取得控件 `bounds` → 生成带高亮的步骤
- [ ] **M2 · 步骤编排**：自动切分、手动增删/合并、文案改写
- [ ] **M3 · 导出**：PDF / Markdown / HTML 分享页
- [ ] M4 · AI 说明生成（本地模型 + BYOK）
- [ ] M5 · 脱敏（密码框、证件号、手动遮罩）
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

## 文档

- [技术选型决策](docs/adr/0001-tech-stack.md)
- [文档数据模型](docs/adr/0002-document-model.md)

## License

私有项目，未授权。

## 内部简称

`SL` — StepLens。