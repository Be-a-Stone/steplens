#!/usr/bin/env bash
# Windows 正式打包：版本 +1（默认）-> tauri build -> 产物归档到 result/<版本>
#  -> 尝试构建 Android APK（工具链可用时）-> 发布到 GitHub Releases。
#
#   npm run package:win
#   STEPLENS_NO_BUMP=1       使用当前版本，不自动 +1
#   STEPLENS_SKIP_RELEASE=1  只打包不发布 Release
#   STEPLENS_SKIP_ANDROID=1  跳过 Android APK 构建
#   STEPLENS_RESULT_DIR      覆盖归档根目录（默认 ~/Desktop/result）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DESKTOP="$ROOT/apps/desktop"
RESULT="${STEPLENS_RESULT_DIR:-$HOME/Desktop/result}"

if [ "${STEPLENS_NO_BUMP:-0}" = "1" ]; then
  echo "[1/5] 使用当前版本（不 +1）"
  VERSION="$(bash "$ROOT/scripts/version.sh" show)"
else
  CUR="$(bash "$ROOT/scripts/version.sh" show)"
  if printf '%s' "$CUR" | grep -q -- '-preview\.'; then
    echo "[1/5] 预览版编号 +1（bump preview）"
    bash "$ROOT/scripts/version.sh" bump preview >/dev/null
  elif printf '%s' "$CUR" | grep -q -- '-beta\.'; then
    echo "[1/5] Beta 版编号 +1（bump beta）"
    bash "$ROOT/scripts/version.sh" bump beta >/dev/null
  else
    echo "[1/5] 版本号 patch +1"
    bash "$ROOT/scripts/version.sh" bump patch >/dev/null
  fi
  VERSION="$(bash "$ROOT/scripts/version.sh" show)"
fi
echo "      -> $VERSION"

echo "[2/5] tauri build（release + NSIS）"
cd "$DESKTOP"
npx tauri build

echo "[3/5] 归档到 $RESULT/$VERSION/"
OUT="$RESULT/$VERSION"
mkdir -p "$OUT"

SETUP="$ROOT/target/release/bundle/nsis/StepLens_${VERSION}_x64-setup.exe"
if [ ! -f "$SETUP" ]; then
  echo "未找到安装包：$SETUP" >&2
  exit 1
fi
cp -f "$SETUP" "$OUT/"
echo "      Windows 安装包：$OUT/StepLens_${VERSION}_x64-setup.exe"

# 便携版（tauri 的裸 exe）若存在，一并归档并按发布资产名命名。
PORTABLE_SRC="$ROOT/target/release/steplens-desktop.exe"
if [ -f "$PORTABLE_SRC" ]; then
  cp -f "$PORTABLE_SRC" "$OUT/StepLens_${VERSION}_x64-portable.exe"
  echo "      Windows 便携版：$OUT/StepLens_${VERSION}_x64-portable.exe"
fi

if [ "${STEPLENS_SKIP_ANDROID:-0}" = "1" ]; then
  echo "[4/5] 跳过 Android（STEPLENS_SKIP_ANDROID=1）"
else
  echo "[4/5] Android APK（工具链可用时）"
  if ! bash "$ROOT/scripts/android/build-apk.sh" "$VERSION"; then
    echo "      Android 构建未完成，详见上方日志；Windows 产物不受影响。"
  fi
fi

if [ "${STEPLENS_SKIP_RELEASE:-0}" = "1" ]; then
  echo "[5/5] 跳过 GitHub Release（STEPLENS_SKIP_RELEASE=1）"
else
  echo "[5/5] 发布到 GitHub Releases"
  bash "$ROOT/scripts/windows/publish-release.sh" "$VERSION" "$OUT/StepLens_${VERSION}_x64-setup.exe"
fi
