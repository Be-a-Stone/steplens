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
  if printf '%s' "$CUR" | grep -q -- '-beta\.'; then
    echo "[1/5] Beta 编号 +1（bump beta）"
    bash "$ROOT/scripts/version.sh" bump beta >/dev/null
  elif printf '%s' "$CUR" | grep -q -- '-preview\.'; then
    echo "[1/5] 预览版编号 +1（bump preview）"
    bash "$ROOT/scripts/version.sh" bump preview >/dev/null
  else
    echo "[1/5] 版本号 patch +1"
    bash "$ROOT/scripts/version.sh" bump patch >/dev/null
  fi
  VERSION="$(bash "$ROOT/scripts/version.sh" show)"
fi
echo "      -> $VERSION"

echo "[2/5] 安装版 tauri build（release + NSIS，完整功能）"
cd "$DESKTOP"
npx tauri build

echo "[3/5] 归档到 $RESULT/$VERSION/"
OUT="$RESULT/$VERSION"
mkdir -p "$OUT"
SETUP_OUT="$OUT/StepLens_${VERSION}_x64-setup.exe"
MANIFEST_OUT="$OUT/SHA256SUMS.txt"

SETUP="$ROOT/target/release/bundle/nsis/StepLens_${VERSION}_x64-setup.exe"
if [ ! -f "$SETUP" ]; then
  echo "未找到安装包：$SETUP" >&2
  exit 1
fi
rm -f "$SETUP_OUT" "$MANIFEST_OUT"
cp -f "$SETUP" "$SETUP_OUT"
echo "      Windows 安装包：$SETUP_OUT"

if [ "${STEPLENS_SKIP_ANDROID:-0}" = "1" ]; then
  echo "[4/5] 跳过 Android（STEPLENS_SKIP_ANDROID=1）"
else
  echo "[4/5] Android APK（工具链可用时）"
  if ! bash "$ROOT/scripts/android/build-apk.sh" "$VERSION"; then
    echo "      Android 构建未完成，详见上方日志；Windows 产物不受影响。"
  fi
fi

# 生成 SHA256 清单（覆盖当前归档目录内本版本的所有产物）。
{
  cd "$OUT"
  : > "$MANIFEST_OUT"
  for f in "StepLens_${VERSION}_x64-setup.exe" "StepLens_${VERSION}_universal.dmg" "StepLens_${VERSION}_android.apk"; do
    [ -f "$f" ] || continue
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum "$f" >> "$MANIFEST_OUT"
    else
      shasum -a 256 "$f" >> "$MANIFEST_OUT"
    fi
  done
}
echo "      SHA256 清单：$MANIFEST_OUT"

if [ "${STEPLENS_SKIP_RELEASE:-0}" = "1" ]; then
  echo "[5/5] 跳过 GitHub Release（STEPLENS_SKIP_RELEASE=1）"
else
  echo "[5/5] 发布到 GitHub Releases"
  bash "$ROOT/scripts/windows/publish-release.sh" "$VERSION" "$SETUP_OUT"
fi
