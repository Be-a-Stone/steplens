#!/usr/bin/env bash
# Windows 正式打包：版本 patch +1 -> tauri build -> 安装包拷到桌面 result
#  -> 发布到 GitHub Releases（需 gh 已登录）。
#
#   npm run package:win
#   STEPLENS_NO_BUMP=1  使用当前版本，不自动 +1
#   STEPLENS_SKIP_RELEASE=1  只打包不发布 Release
#   STEPLENS_RESULT_DIR  覆盖归档目录
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DESKTOP="$ROOT/apps/desktop"
RESULT="${STEPLENS_RESULT_DIR:-$HOME/Desktop/result}"

if [ "${STEPLENS_NO_BUMP:-0}" = "1" ]; then
  echo "[1/4] 使用当前版本（不 +1）"
  VERSION="$(bash "$ROOT/scripts/version.sh" show)"
else
  echo "[1/4] 版本号 patch +1"
  bash "$ROOT/scripts/version.sh" bump patch >/dev/null
  VERSION="$(bash "$ROOT/scripts/version.sh" show)"
fi
echo "      -> $VERSION"

echo "[2/4] tauri build（release + NSIS）"
cd "$DESKTOP"
npx tauri build

echo "[3/4] 归档安装包到 $RESULT"
mkdir -p "$RESULT"
SETUP="$ROOT/target/release/bundle/nsis/StepLens_${VERSION}_x64-setup.exe"
if [ ! -f "$SETUP" ]; then
  echo "未找到安装包：$SETUP" >&2
  exit 1
fi
cp -f "$SETUP" "$RESULT/"
echo "      完成：$RESULT/StepLens_${VERSION}_x64-setup.exe"

if [ "${STEPLENS_SKIP_RELEASE:-0}" = "1" ]; then
  echo "[4/4] 跳过 GitHub Release（STEPLENS_SKIP_RELEASE=1）"
else
  echo "[4/4] 发布到 GitHub Releases"
  bash "$ROOT/scripts/windows/publish-release.sh" "$VERSION" "$SETUP"
fi