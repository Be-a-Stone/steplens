# CLAUDE.md — StepLens 项目协作规范与记忆

本文件是 StepLens 仓库内的 Agent 项目记忆。克隆仓库后先阅读并遵循；如与其他临时说明冲突，以用户的当次明确指示为准。

## 项目概览

- StepLens：在正常操作软件时自动记录点击/快捷键/滚动，自动圈选控件，编辑标注并导出 HTML / Markdown / Word / PDF 分步文档；本地优先，Rust 共享核心。
- 仓库：`Be-a-Stone/steplens`（私有），默认分支 `main`。
- 主要目录：
  - `core/`：Rust 共享核心（领域模型、事件合并、导出、隐私、存储、AI 接口等）。
  - `apps/desktop/`：Tauri 2 桌面端（`src-tauri/` Rust 后端 + `src/` React/TypeScript 前端，`src/preview/` 为浏览器预览 mock）。
  - `apps/mobile/`：Capacitor Android Beta 前端（含无障碍/MediaProjection 录制与权限插件）。
  - `apps/landing/`：纯静态落地页（`index.html`、`styles.css`、`main.js`、`docs.js`、`download-config.js`、`assets/`、`downloads/`，无构建步骤）。
  - `apps/browser-extension/`：Chrome / Edge Manifest V3 网页录制扩展（点击/输入/滚动/跳转 + 截图，导出 HTML/Markdown/StepLens 项目 zip）。
  - `skills/steplens-tutorial/`：可独立安装的 Agent Skill（`SKILL.md` + Python 3 标准库脚本 `build_tutorial.py`），生成 StepLens 项目、HTML 与 Markdown 教程；`scripts/package-extras.py` 打包到 `apps/landing/downloads/`。
  - `scripts/`：版本、打包、发布、Android 签名构建脚本。
- 版本阶段：`0.1.0`–`0.9.0` 为测试版；`1.0.0-preview.N` 为预览版（历史阶段，`bump preview`）；当前处于 **Beta 阶段**（`1.0.0-beta.N`，用 `bump beta` 递增）；稳定后去掉预发布后缀发布正式版 `1.0.0`。
- 与用户沟通使用中文。

## 平台代码组织：按目录隔离

- 跨平台共用逻辑上提到共享层；平台专属实现各自放进对应平台文件夹（如 `apps/desktop/src-tauri/src/capture/macos/`、`capture/windows/`），共享入口留在 `capture/mod.rs` 等共享层，不要在单文件里散落 `#[cfg]` 分支栈。
- 应用按端隔离：`apps/desktop`、`apps/mobile`、`apps/landing` 各自独立。
- 不为每个平台单独建 Rust crate（workspace 会编译非本平台成员而报错）；采用单 crate + 平台子目录 + `cfg` 分派。

## 提交与推送节奏

- 每完成一个独立小阶段就在**本地提交一次**（小步、可回滚、每个 commit 可独立理解/编译），不要攒到最后一次性提交。
- 全部阶段完成后再统一执行 `git push origin main`；除非用户明确要求中途推送，否则不要提前推送。
- 未经用户明确要求，不要部署阿里云或创建/修改线上状态。
- 密钥与本地环境不入库：`.env*`、`*.pem` 等已在 `.gitignore` 中，绝不提交。

## 版本规范（SemVer + preview / beta 递增）

- 遵循语义化版本：修复 → patch；向后兼容的新功能 → minor；破坏性变更 → major；Beta 期在 `1.0.0-beta.N` 上 `bump beta`（历史预览期使用 `bump preview`）。在提交信息与 CHANGELOG 中写明本次 SemVer 归类及理由。
- 预发布阶段顺序：`dev` < `preview` < `alpha` < `beta` < `rc` < 正式版；`update.rs` 的版本比较按阶段排序，不按标识字典序。
- 版本号命令：
  - `bash scripts/version.sh show`
  - `bash scripts/version.sh bump beta`（或 `bump preview|patch|minor|major|release|set <version>`）
- `scripts/version.sh` 会同步三处：根 `Cargo.toml`（`[workspace.package].version`）、`apps/desktop/package.json`、`apps/desktop/src-tauri/tauri.conf.json`。
- 还需要同步以下位置，保证版本一致：
  - `Cargo.lock`（`steplens-core` / `steplens-desktop` 两处 version，可由 `cargo check`/`cargo metadata` 触发更新或手动同步）。
  - `apps/desktop/package-lock.json`（在 `apps/desktop` 执行 `npm install --package-lock-only` 或同步顶部 version 字段）。
  - `apps/mobile/package.json`、`apps/mobile/package-lock.json` 与 `apps/mobile/android/app/build.gradle`（`versionName` 同步、`versionCode` 递增）。
  - `CHANGELOG.md`：按 Keep a Changelog 新增 `## [<版本>] - <日期>` 条目，分类记录新增/变更/修复/说明，并写明 SemVer 归类理由。
  - `README.md`：更新顶部状态与版本说明中的当前版本号（如 `1.0.0-beta.1`）。
  - 落地页：
    - `apps/landing/download-config.js` 的 `version`（`targets` 文件名随 version 拼接；GitHub 直链由 version 生成；macOS DMG 官方产物为 `StepLens_<version>_universal.dmg`，同时支持 arm64 与 x86_64）。
    - `apps/landing/index.html` 中的版本号文案、Release 链接与安装包文件名。
    - `apps/landing/main.js` 中 `EN_TEXT` 里的版本号英文翻译。
    - `apps/landing/docs.js` 中的平台阶段说明；更新后可运行 `python apps/qq-bot/scripts/build_kb.py` 同步机器人知识库。
  - 桌面端预览 mock `apps/desktop/src/preview/setup.ts`：当前版本号改为新版本；`check_update` 的 `latestVersion`、下载文件名和链接保持**比当前高一位**的预发布编号（如当前 beta.1 则 mock latest 为 beta.2），用于演示更新流程。

## 打包、归档与 GitHub Release

### 发版顺序（推荐，保证 tag 指向含版本号的提交）

1. 按上节更新版本号、CHANGELOG、README、落地页、锁文件与预览 mock。
2. 本地提交并推送 `main`（发版前先完成版本提交）。
3. 在 `apps/desktop` 执行：
   ```bash
   cd apps/desktop && STEPLENS_NO_BUMP=1 npm run package:win
   ```
4. 核验桌面归档目录与 GitHub Release 资产，必要时同步落地页并部署阿里云。

### `npm run package:win`（`scripts/windows/package.sh`）做什么

- 未设置 `STEPLENS_NO_BUMP=1` 时自动递增版本：Beta 版 `bump beta`、预览版 `bump preview`，否则 `bump patch`。
- 先执行 `npx tauri build`（release + NSIS 安装包，默认完整功能）。
- 再执行 `VITE_PORTABLE_BUILD=1 npx tauri build --no-bundle --features portable` 构建便携版变体：Rust `portable` feature 编译排除 `automation`/`mcp`/`tool_install` 及相关命令与 `new_ai` 快捷键，前端按 `AI_AUTOMATION_ENABLED` 隐藏「AI 自动生成」模式、屏幕操控设置与相关按钮。
- 产物归档到 `~/Desktop/result/<版本>/`（Windows 即 `C:\Users\admin\Desktop\result\<版本>\`，可用 `STEPLENS_RESULT_DIR` 覆盖）：
  - `StepLens_<版本>_x64-setup.exe`（NSIS 安装包，完整功能）
  - `StepLens_<版本>_x64-portable.exe`（便携版，保留手动录制/编辑导出/内置插件与可选 AI 文案，不含 AI 自动操控、屏幕操控与 MCP；数据位于 exe 同级 `StepLensData/`，源文件 `target/release/steplens-desktop.exe`）
  - Android 工具链可用时尝试构建 `StepLens_<版本>_android.apk`（`STEPLENS_SKIP_ANDROID=1` 可跳过）。
- 调用 `scripts/windows/publish-release.sh <版本> <setup.exe> [portable.exe]` 发布 GitHub Release（`STEPLENS_SKIP_RELEASE=1` 只打包不发布）；便携版显式使用归档目录中的 `StepLens_<版本>_x64-portable.exe`，并一并上传归档目录生成的 `SHA256SUMS.txt`。
- 便携版归档后执行自检：确认不含 AI 自动操控 / 屏幕操控 / MCP 命令，且包含插件与诊断命令。
- 其他环境变量：`STEPLENS_RESULT_DIR`、`STEPLENS_REPO`、`STEPLENS_RELEASE_TARGET`。

### `npm run package:mac`（`scripts/macos/package.sh`）做什么

- 使用 `scripts/build-signed.sh --target universal-apple-darwin --bundles dmg` 构建完整功能 macOS 通用二进制（`.app` 内含 arm64 + x86_64 捕获助手 `steplens-helper`）。
- 校验 `Info.plist` 版本与当前版本一致、主程序与捕获助手为通用二进制、`codesign --deep --strict` 校验通过。
- 归档 `StepLens_<版本>_universal.dmg` 到 `~/Desktop/result/<版本>/`，并在该目录生成/更新 `SHA256SUMS.txt`（保留归档目录中其它平台既有条目，按文件名去重）。
- `scripts/windows/publish-release.sh` / `publish-release.mjs` 在归档目录存在 `StepLens_<版本>_universal.dmg` 时会一并上传；Release 说明（`release-notes.mjs`）包含 macOS DMG 行与安装说明。
- macOS 的 WebView 数据由系统 WebKit 管理（`webview_data_dir()` 在非 Windows 返回 `None`），自定义数据目录只迁移 `projects/settings.json/plugins.json/tools/tools.json`。

### GitHub Release 说明统一结构

- 由 `scripts/windows/release-notes.mjs`（`buildReleaseNotes(version, repo)`）自动生成，`publish-release.sh`（gh 与 REST 路径）与 `publish-release.mjs` 均调用：
  1. 标题：`## StepLens v<版本>（测试版 / 预览版 / Beta 版 / 正式版）`
  2. 版本概述段落（阶段说明 + 指向 What's new）
  3. `### Download` 表格：逐行列出 Windows 安装包 `StepLens_<版本>_x64-setup.exe`、便携版 `StepLens_<版本>_x64-portable.exe`、macOS 通用 `StepLens_<版本>_universal.dmg`、Android `StepLens_<版本>_android.apk` 及 `SHA256SUMS.txt` 的 Release 资产下载链接、格式/适用平台与安装方式
  4. `**安装说明**` 列表（含 Windows SmartScreen 未签名提示、macOS 未公证首次打开提示、Android 未知来源安装）
  5. `## What's new`：自动从 `CHANGELOG.md` 对应版本条目完整提取
- 发布通道：优先 `gh` CLI；不可用时回退 GitHub REST API（`publish-release.mjs`，凭据取自本机 `git credential fill` 的 GitHub token）。两条路径在 Release 已存在时都会更新说明并覆盖上传资产（REST 用 `PATCH /repos/<repo>/releases/<id>`）。
- tag 为 `v<版本>`，默认 target 为触发时 `HEAD` 提交。
- `Be-a-Stone/steplens` 是公开仓库；核验 Release 可用 `gh` 或 REST API。
- 发布 macOS DMG 后需把其 SHA256 追加到 Release 的 `SHA256SUMS.txt`（安装版应用内更新会下载并校验该文件）。

## 落地页部署到阿里云

- 本地预览（无构建）：
  ```bash
  python -m http.server 4173 --bind 127.0.0.1 --directory apps/landing
  ```
- 服务器：`root@121.40.208.106`
- SSH 密钥：`C:\Users\admin\Downloads\windows.pem`（Git Bash：`/c/Users/admin/Downloads/windows.pem`），连接时直接使用，不要重复询问凭据；若当前电脑没有该密钥，先向用户确认获取方式，不要把密钥写入仓库。
- 域名：`https://lyq.homes/`（80 自动 301 到 HTTPS）；Nginx 配置 `/etc/nginx/sites-enabled/stepslens` → `/etc/nginx/sites-available/stepslens`；站点目录 `/var/www/stepslens`；服务 `nginx.service`（systemd enabled）；HTTPS 证书由 Certbot 管理（`certbot.timer`）。
- 部署流程（仅在用户要求时执行；部署前确认改动已提交推送）：
  1. 备份并只保留最近 3 份：
     ```bash
     ssh -i /c/Users/admin/Downloads/windows.pem root@121.40.208.106 'set -e; TS=$(date +%Y%m%d-%H%M%S); tar -C /var/www/stepslens -czf /var/www/stepslens-backup-$TS.tar.gz .; ls -1t /var/www/stepslens-backup-*.tar.gz | tail -n +4 | xargs -r rm -f; echo "backup=/var/www/stepslens-backup-$TS.tar.gz"'
     ```
  2. 上传同步并修正权限（静态文件无需重启 Nginx）：
     ```bash
     tar -C apps/landing -cf - . | ssh -i /c/Users/admin/Downloads/windows.pem root@121.40.208.106 'set -e; tar -C /var/www/stepslens -xf -; chmod -R u+rwX,go+rX /var/www/stepslens'
     ```
  3. 校验：本地与远端 `/var/www/stepslens` 对 `index.html`、`styles.css`、`main.js` 做 `sha256sum` 比对；`nginx -t` 通过且 `systemctl is-active nginx` 为 `active`；`curl -s -o /dev/null -w "%{http_code}" https://lyq.homes/` 返回 200，并确认线上页面包含最新版本号/改动。
- 落地页开发约定：
  - 下载渠道与版本集中配置在 `apps/landing/download-config.js`（`window.STEPLENS_DOWNLOAD_CONFIG`）；渠道 `url` 为空或含 `REPLACE`/`TODO`/`PLACEHOLDER` 时显示“待补充”并禁用；`overrides` 可覆盖各平台链接。所有下载按钮统一打开“选择下载途径”弹窗（`.dl-modal`）。
  - 保持滚动流畅：不要重新引入 `background-attachment: fixed`、fixed 页脚 + `ResizeObserver` 高度回写、未节流 scroll 监听；使用 sticky 背景层、sticky 底部页脚和 rAF 节流。
  - 改动后验证浅色/深色主题、中英文切换、下载弹窗和移动端单列布局。

## 商业化与防白嫖诉求

- 用户 2026-12-15 明确：StepLens 后续可能商业化收费，不希望他人无偿商用或直接套壳拿去盈利。
- 涉及开源协议、许可证、发布方式、源码开放范围、社区贡献/CLA 等决策时，优先保留商业授权空间并防止竞品直接套壳商用；不要默认推荐宽松协议或允许无限制商用。
- 当前仓库虽已有 `LICENSE`，任何许可证调整都应视为高风险决策，需先向用户确认。
