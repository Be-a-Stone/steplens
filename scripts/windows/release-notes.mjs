// 生成 GitHub Release 正文：Download 产物清单 + 安装说明 + CHANGELOG 更新内容。
//
//   node scripts/windows/release-notes.mjs <version>   # 输出到 stdout
//
// 也导出 buildReleaseNotes(version, repo) 供 publish-release.mjs 复用。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../..");
export const REPO = process.env.STEPLENS_REPO || "Be-a-Stone/steplens";

function stageLabel(version) {
  if (version.startsWith("0.")) return "测试版";
  if (version.includes("-preview.")) return "预览版";
  if (version.includes("-beta.")) return "Beta 版";
  return "正式版";
}

function changelogSection(version) {
  try {
    const md = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
    const esc = version.replace(/\./g, "\\.");
    const m = md.match(new RegExp(`## \\[${esc}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`));
    if (m && m[1].trim()) return m[1].trim();
  } catch {
    /* 忽略 */
  }
  return null;
}

/** 构建 Release 正文。 */
export function buildReleaseNotes(version, repo = REPO) {
  const tag = `v${version}`;
  const stage = stageLabel(version);
  const base = `https://github.com/${repo}/releases/download/${tag}`;
  const asset = (name) => `[${name}](${base}/${name})`;

  const setup = `StepLens_${version}_x64-setup.exe`;
  const portable = `StepLens_${version}_x64-portable.exe`;
  const macos = `StepLens_${version}_universal.dmg`;
  const apk = `StepLens_${version}_android.apk`;

  const summary =
    stage === "预览版"
      ? "本次为预览版发布，包含桌面端（Windows x64、macOS 通用二进制）与 Android 端产物，新增功能与修复见下方「What's new」。"
      : stage === "Beta 版"
        ? "本次为 Beta 版发布，包含 Windows x64、macOS 通用二进制与 Android 端产物，更新内容见下方「What's new」。"
        : stage === "测试版"
          ? "本次为测试版发布，包含桌面端（Windows x64、macOS 通用二进制）与 Android 端产物，更新内容见下方「What's new」。"
          : "本次为正式版发布，包含桌面端（Windows x64、macOS 通用二进制）与 Android 端产物，更新内容见下方「What's new」。";

  const body = [
    `## StepLens ${tag}（${stage}）`,
    "",
    `StepLens 是一款在你正常操作软件时自动记录操作、自动圈选控件并生成图文分步文档的工具。${summary}`,
    "",
    "### Download",
    "",
    "| 平台 | 产物 | 格式 / 适用平台 | 安装方式 |",
    "| --- | --- | --- | --- |",
    `| Windows | ${asset(setup)} | NSIS 安装包（Windows 10/11 x64，.exe） | 双击运行，按安装向导完成；未签名，首次启动如出现 SmartScreen 提示请选择「更多信息 → 仍要运行」 |`,
    `| Windows | ${asset(portable)} | 便携版（Windows 10/11 x64，.exe） | 免安装，下载后直接双击运行 |`,
    `| macOS | ${asset(macos)} | 通用 DMG（Apple Silicon / Intel，macOS 13+） | 打开 DMG 将 StepLens.app 拖入「应用程序」；本地自签名、未做 Apple 公证，首次打开需在「系统设置 → 隐私与安全性」中允许 |`,
    `| Android | ${asset(apk)} | Android APK（release 签名） | 传到 Android 设备/模拟器，允许安装未知来源应用后安装；首次启动会进入权限引导，可在「设置 → 权限设置」中修改 |`,
    "",
    "**安装说明**",
    "",
    "- Windows 用户建议优先下载 `x64-setup.exe` 安装包；需要免安装或绿色携带时使用 `x64-portable.exe`。",
    "- macOS 用户下载 `universal.dmg` 即可，同时支持 Apple Silicon 与 Intel；产物使用本地自签名、未做 Apple 公证，首次打开需在「系统设置 → 隐私与安全性」中允许。",
    "- Android 端（Android 7.0+）支持无障碍 + MediaProjection 屏幕录制与截图步骤生成、文档浏览编辑、快速发送、权限设置（无障碍 / Shizuku / Root / 悬浮窗）与首次启动引导；Shizuku 需先在设备上安装并启动服务后发起授权。",
    stage === "Beta 版"
      ? "- 本 Release 为 Beta 版本，包含 Windows 安装版/便携版、macOS 通用 DMG 与 Android APK 产物，均已提供下载。"
      : "- Windows 与 Android 安装包会随版本发布陆续补充到本 Release。",
    "",
    "## What's new",
    "",
    changelogSection(version) || `详见仓库 CHANGELOG.md 中的 ${tag} 条目。`,
    "",
  ].join("\n");
  return body;
}

// 直接运行脚本时输出到 stdout
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = process.argv[2];
  if (!version) {
    console.error("用法：node release-notes.mjs <version>");
    process.exit(2);
  }
  process.stdout.write(buildReleaseNotes(version));
}
