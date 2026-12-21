#!/usr/bin/env bash
# macOS 打包：使用稳定本地签名身份构建 Universal DMG -> 校验产物 -> 归档到 result/<版本>/
#  -> 生成/更新 SHA256SUMS.txt（保留归档目录里其它平台的既有条目）。
#
#   bash scripts/macos/package.sh [--target universal-apple-darwin]
#
#   STEPLENS_NO_BUMP=1      保持当前版本不递增（默认同样不自动递增，版本由 scripts/version.sh 管理）
#   STEPLENS_RESULT_DIR     覆盖归档根目录（默认 ~/Desktop/result）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RESULT="${STEPLENS_RESULT_DIR:-$HOME/Desktop/result}"
TARGET="universal-apple-darwin"

while [ $# -gt 0 ]; do
  case "$1" in
    --target)
      TARGET="${2:-$TARGET}"
      shift 2
      ;;
    *)
      echo "未知参数：$1" >&2
      exit 2
      ;;
  esac
done

if [ "$(uname -s)" != "Darwin" ]; then
  echo "此脚本只能在 macOS 上运行。" >&2
  exit 1
fi

VERSION="$(bash "$ROOT/scripts/version.sh" show)"
echo "[1/4] 当前版本：$VERSION（target=$TARGET）"

echo "[2/4] tauri build（release + universal DMG）"
bash "$ROOT/scripts/build-signed.sh" --target "$TARGET" --bundles dmg

APP="$ROOT/target/$TARGET/release/bundle/macos/StepLens.app"
DMG="$ROOT/target/$TARGET/release/bundle/dmg/StepLens_${VERSION}_universal.dmg"
if [ ! -d "$APP" ]; then
  echo "未找到应用包：$APP" >&2
  exit 1
fi
if [ ! -f "$DMG" ]; then
  echo "未找到安装包：$DMG" >&2
  exit 1
fi

echo "[3/4] 校验产物（版本 / 架构 / 签名）"
plist_ver="$(plutil -p "$APP/Contents/Info.plist" | sed -n 's/.*"CFBundleShortVersionString" => "\(.*\)"/\1/p')"
if [ "$plist_ver" != "$VERSION" ]; then
  echo "版本号不一致：Info.plist=$plist_ver，期望 $VERSION" >&2
  exit 1
fi
lipo -archs "$APP/Contents/MacOS/steplens-desktop"
codesign --verify --deep --strict "$APP"
codesign --verify "$DMG"
if [ -f "$APP/Contents/Resources/steplens-helper" ]; then
  helper_archs="$(lipo -archs "$APP/Contents/Resources/steplens-helper")"
  echo "      捕获助手架构：$helper_archs"
  case "$helper_archs" in
    *x86_64*arm64*|*arm64*x86_64*) ;;
    *)
      echo "捕获助手不是通用二进制：$helper_archs" >&2
      exit 1
      ;;
  esac
else
  echo "警告：未找到捕获助手 Contents/Resources/steplens-helper" >&2
fi
echo "      版本：$plist_ver，签名校验通过"

echo "[4/4] 归档到 $RESULT/$VERSION/ 并生成 SHA256SUMS.txt"
OUT="$RESULT/$VERSION"
mkdir -p "$OUT"
DMG_OUT="$OUT/StepLens_${VERSION}_universal.dmg"
MANIFEST_OUT="$OUT/SHA256SUMS.txt"
cp -f "$DMG" "$DMG_OUT"

python3 - "$OUT" "$VERSION" <<'PY'
import hashlib
import sys
from pathlib import Path

out = Path(sys.argv[1])
version = sys.argv[2]
manifest = out / "SHA256SUMS.txt"
pattern = f"StepLens_{version}_*"
allowed_suffix = (".exe", ".dmg", ".apk")

def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

local = {p.name: p for p in sorted(out.glob(pattern)) if p.is_file() and p.suffix in allowed_suffix}
kept = {}
if manifest.is_file():
    for line in manifest.read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) != 2:
            continue
        name = parts[1].lstrip("*")
        if name in local:
            continue
        path = out / name
        if path.is_file():
            kept[name] = sha256(path)
        else:
            # 保留其它平台已在 Release 上的校验值（本机归档目录没有该文件时）。
            kept[name] = parts[0]
for name, path in local.items():
    kept[name] = sha256(path)
lines = [f"{kept[name]} *{name}" for name in sorted(kept)]
manifest.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines))
PY

echo "      macOS 安装包：$DMG_OUT"
echo "      SHA256 清单：$MANIFEST_OUT"