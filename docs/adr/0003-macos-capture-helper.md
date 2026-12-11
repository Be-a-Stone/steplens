# ADR 0003 · macOS 捕获层采用 Swift 小助手

- 状态：已采纳（M1）
- 日期：2026-12-12

## 背景

ADR 0001 定的是"平台专属能力用 Rust 直接调 `objc2` 实现"。进入 M1 后，捕获链路要同时用
到 CGEventTap、Accessibility、ScreenCaptureKit 三套异步 API，且 ScreenCaptureKit 的
`SCStream` / `SCScreenshotManager` 在 Rust 侧目前只有不完整的社区绑定。纯用 `objc2`
手写这几条链路，代码量大、协议/回调容易出错，且调试成本高。

## 决策

macOS 捕获层写成一个**独立 Swift 可执行文件**（`src-tauri/helper/main.swift`），由
`build.rs` 在编译期用 `swiftc` 构建并注入路径，运行时由 Rust 壳以子进程拉起，双方通过
**stdin/stdout 的 NDJSON** 通信：

```
Rust 壳 ──spawn──▶ steplens-helper (Swift)
          ◀──NDJSON(click/key/scroll/status)──
```

Rust 侧收到事件后交给 `steplens-core` 的 `StepRecorder` 归一化、合并、生成文案。

## 理由

- **风险前置**：三权限串联是本项目最大未知项，Swift 能最快跑通并验证。
- **边界干净**：助手只做"采集"，一切产品逻辑仍在 Rust core；Windows/Android 各自写等价
  助手即可，core 不动。
- **可替换**：通信协议是稳定的 JSON schema。后续若 `objc2` 绑定成熟，可把助手逐步内联成
  原生模块，协议层不变。

## 代价

- 产物多了个可执行文件，分发时需一起签名/公证（M6 前处理）。
- 非 macOS 目标不编译助手；`build.rs` 失败时应用仍可启动，但录制功能会给出明确错误。
- 事件顺序依赖子进程 stdout，极端高并发点击下由 `StepRecorder` 的合并规则兜底。

## 已知限制

- 浏览器内部控件拿不到完整 AX 树时，`target` 会退化为窗口级，圈选落空（方案：M2 引入视觉降级）。
- 菜单类点击存在"点完菜单已消失"的时序问题。当前助手在点击发生的同一轮 runloop 里异步
  截帧，实测能抓到点击前画面；若仍失败，`Shot.mode` 会落为 `current` 并在 UI 标注。