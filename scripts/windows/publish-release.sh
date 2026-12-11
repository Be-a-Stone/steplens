#!/usr/bin/env bash
# 把某个版本的安装包发布到 GitHub Releases。
#
#   bash scripts/windows/publish-release.sh <version> <installer.exe>
#
# 依赖 `gh` CLI 已安装并登录（github.com），且对目标仓库有写权限。
# 未安装/未登录时只提示并退出 0，不阻断打包。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VERSION="${1:-}"
SETUP="${2:-}"
REPO="${STEPLENS_REPO:-Be-a-Stone/steplens}"
TAG="v${VERSION}"

if [ -z "$VERSION" ] || [ -z "$SETUP" ]; then
  echo "用法：$0 <version> <installer.exe>" >&2
  exit 2
fi
if [ ! -f "$SETUP" ]; then
  echo "找不到安装包：$SETUP" >&2
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "[release] 未安装 gh CLI，跳过 GitHub Release 发布。"
  echo "          安装并登录后重试：winget install --id GitHub.cli && gh auth login"
  exit 0
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "[release] gh 未登录，跳过 GitHub Release 发布。请先运行：gh auth login"
  exit 0
fi

# 从 CHANGELOG.md 抽取该版本的段落作为 release notes。
NOTES="$(mktemp)"
trap 'rm -f "$NOTES"' EXIT
awk -v v="$VERSION" '
  $0 ~ "^## \\["v"\\]" { f = 1 }
  f && /^## \[/ && $0 !~ "^## \\["v"\\]" { exit }
  f { print }
' "$ROOT/CHANGELOG.md" > "$NOTES"
if [ ! -s "$NOTES" ]; then
  printf 'StepLens %s\n\n详见仓库 CHANGELOG.md。\n' "$TAG" > "$NOTES"
fi

PORTABLE="$ROOT/target/release/steplens-desktop.exe"
ASSETS=("$SETUP")
if [ -f "$PORTABLE" ]; then
  ASSETS+=("$PORTABLE")
fi

if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
  echo "[release] 已存在 $TAG，覆盖上传资产。"
  gh release upload "$TAG" "${ASSETS[@]}" --repo "$REPO" --clobber
else
  echo "[release] 创建 $TAG 并上传资产。"
  gh release create "$TAG" "${ASSETS[@]}" \
    --repo "$REPO" \
    --target main \
    --title "StepLens ${TAG}" \
    --notes-file "$NOTES"
fi
echo "[release] 完成：https://github.com/${REPO}/releases/tag/${TAG}"