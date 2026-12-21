#!/usr/bin/env bash
# 把某个版本的安装包（及便携版、SHA256 清单）发布到 GitHub Releases。
#
#   bash scripts/windows/publish-release.sh <version> <installer.exe> [portable.exe]
#
# 优先使用 `gh` CLI；没有 gh 时回退到 GitHub REST API（复用本机 git 凭据）。
# 两处都不可用则只提示并退出 0，不阻断打包。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VERSION="${1:-}"
SETUP="${2:-}"
REPO="${STEPLENS_REPO:-Be-a-Stone/steplens}"
TAG="v${VERSION}"
TARGET="${STEPLENS_RELEASE_TARGET:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo main)}"
OUT_DIR="$(dirname "$SETUP")"
PORTABLE="${3:-$OUT_DIR/StepLens_${VERSION}_x64-portable.exe}"
MANIFEST="$OUT_DIR/SHA256SUMS.txt"

if [ -z "$VERSION" ] || [ -z "$SETUP" ]; then
  echo "用法：$0 <version> <installer.exe> [portable.exe]" >&2
  exit 2
fi
if [ ! -f "$SETUP" ]; then
  echo "找不到安装包：$SETUP" >&2
  exit 1
fi
if [ -f "$PORTABLE" ] && [ "$(basename "$PORTABLE")" != "StepLens_${VERSION}_x64-portable.exe" ]; then
  echo "便携版文件名不符合发布资产命名：$(basename "$PORTABLE")" >&2
  exit 1
fi

tmp_notes="$(mktemp)"
trap 'rm -f "$tmp_notes"' EXIT
if command -v node >/dev/null 2>&1 && [ -f "$ROOT/scripts/windows/release-notes.mjs" ]; then
  STEPLENS_REPO="$REPO" node "$ROOT/scripts/windows/release-notes.mjs" "$VERSION" > "$tmp_notes" || true
fi
if [ ! -s "$tmp_notes" ]; then
  awk -v v="$VERSION" '
    $0 ~ "^## \\["v"\\]" { f = 1 }
    f && /^## \[/ && $0 !~ "^## \\["v"\\]" { exit }
    f { print }
  ' "$ROOT/CHANGELOG.md" > "$tmp_notes"
fi
if [ ! -s "$tmp_notes" ]; then
  printf 'StepLens %s\n\n详见仓库 CHANGELOG.md。\n' "$TAG" > "$tmp_notes"
fi

# 1) 优先 gh
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  APK="$OUT_DIR/StepLens_${VERSION}_android.apk"
  DMG="$OUT_DIR/StepLens_${VERSION}_universal.dmg"
  ASSETS=("$SETUP")
  if [ -f "$PORTABLE" ]; then ASSETS+=("$PORTABLE"); else echo "[release] 未找到便携版，跳过：$PORTABLE" >&2; fi
  [ -f "$DMG" ] && ASSETS+=("$DMG")
  [ -f "$APK" ] && ASSETS+=("$APK")
  if [ -f "$MANIFEST" ]; then ASSETS+=("$MANIFEST"); else echo "[release] 未找到 SHA256SUMS.txt，跳过：$MANIFEST" >&2; fi
  if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
    echo "[release] 已存在 $TAG，更新说明并覆盖上传资产。"
    gh release edit "$TAG" --repo "$REPO" --title "StepLens ${TAG}" --notes-file "$tmp_notes" >/dev/null || true
    gh release upload "$TAG" "${ASSETS[@]}" --repo "$REPO" --clobber
  else
    echo "[release] 通过 gh 创建 $TAG。"
    gh release create "$TAG" "${ASSETS[@]}" \
      --repo "$REPO" --target "$TARGET" \
      --title "StepLens ${TAG}" --notes-file "$tmp_notes"
  fi
  echo "[release] 完成：https://github.com/${REPO}/releases/tag/${TAG}"
  exit 0
fi

# 2) 回退：REST API + 本机 git 凭据
CRED="$(printf 'protocol=https\nhost=github.com\n\n' | GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never git credential fill 2>/dev/null || true)"
TOKEN="$(printf '%s\n' "$CRED" | sed -n 's/^password=//p')"
if [ -n "$TOKEN" ] && command -v node >/dev/null 2>&1; then
  echo "[release] 未找到 gh，使用 GitHub REST API 发布 $TAG。"
  GH_TOKEN_LOCAL="$TOKEN" STEPLENS_REPO="$REPO" \
    node "$ROOT/scripts/windows/publish-release.mjs" "$VERSION" "$SETUP" "$TARGET" "$PORTABLE" "$MANIFEST"
  exit 0
fi

echo "[release] 无 gh 且无可用 git 凭据，跳过 GitHub Release 发布。"
echo "          安装 gh（winget install --id GitHub.cli）并登录，或配置 git 推送凭据后重试。"
exit 0