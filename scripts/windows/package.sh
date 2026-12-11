#!/usr/bin/env bash
# Windows 正式打包：版本 patch +1 -> tauri build -> 安装包拷到桌面 result。
#
#   npm run package:win
#   bash scripts/windows/package.sh
#
# 可用 STEPLENS_RESULT_DIR 覆盖归档目录。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DESKTOP="$ROOT/apps/desktop"
RESULT="${STEPLENS_RESULT_DIR:-$HOME/Desktop/result}"

echo "[1/3] 版本号 patch +1"
bash "$ROOT/scripts/version.sh" bump patch >/dev/null
VERSION="$(bash "$ROOT/scripts/version.sh" show)"
echo "      -> $VERSION"

echo "[2/3] tauri build（release + NSIS）"
cd "$DESKTOP"
npx tauri build

echo "[3/3] 归档安装包到 $RESULT"
mkdir -p "$RESULT"
SETUP="$ROOT/target/release/bundle/nsis/StepLens_${VERSION}_x64-setup.exe"
if [ ! -f "$SETUP" ]; then
  echo "未找到安装包：$SETUP" >&2
  exit 1
fi
cp -f "$SETUP" "$RESULT/"
echo "完成：$RESULT/StepLens_${VERSION}_x64-setup.exe"
