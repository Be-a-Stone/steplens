#!/usr/bin/env bash
# 版本号管理：三处保持一致（根 Cargo.toml workspace、package.json、tauri.conf.json）。
#
#   ./scripts/version.sh            # 查看当前版本
#   ./scripts/version.sh bump       # patch +1（默认）
#   ./scripts/version.sh bump minor  # minor +1
#   ./scripts/version.sh bump major  # major +1
#   ./scripts/version.sh set 0.3.0   # 直接指定
#
# 递增策略：每次改动默认 patch +1（0.1.0 -> 0.1.1），
# 打包时版本号会体现在 .app / .dmg 文件名和 Info.plist 的 CFBundleShortVersionString。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CARGO="$ROOT/Cargo.toml"
PKG="$ROOT/apps/desktop/package.json"
TAURI="$ROOT/apps/desktop/src-tauri/tauri.conf.json"

current() {
  grep -m1 '^version = ' "$CARGO" | sed -E 's/version = "(.*)"/\1/'
}

write_all() {
  local v="$1"
  # 根 Cargo.toml：[workspace.package] 下的 version
  perl -0pi -e "s/^version = \"[^\"]*\"/version = \"$v\"/m" "$CARGO"
  # package.json：顶层 version（保留缩进）
  perl -0pi -e "s/(\"version\":\s*\")[^\"]*(\")/\${1}$v\${2}/" "$PKG"
  # tauri.conf.json：顶层 version
  perl -0pi -e "s/(\"version\":\s*\")[^\"]*(\")/\${1}$v\${2}/" "$TAURI"
}

bump() {
  local kind="${1:-patch}"
  local cur; cur="$(current)"
  IFS='.' read -r major minor patch <<< "$cur"
  case "$kind" in
    patch) patch=$((patch + 1)) ;;
    minor) minor=$((minor + 1)); patch=0 ;;
    major) major=$((major + 1)); minor=0; patch=0 ;;
    *) echo "未知类型：$kind（可选 patch|minor|major）" >&2; exit 1 ;;
  esac
  echo "$major.$minor.$patch"
}

cmd="${1:-show}"
case "$cmd" in
  show) echo "$(current)" ;;
  bump)
    old="$(current)"
    new="$(bump "${2:-patch}")"
    write_all "$new"
    echo "版本号：$old -> $new" 1>&2
    echo "$new"
    ;;
  set)
    [ -n "${2:-}" ] || { echo "用法：$0 set <x.y.z>" >&2; exit 1; }
    write_all "$2"
    echo "版本号设为 $2" 1>&2
    ;;
  *) echo "用法：$0 [show|bump [patch|minor|major]|set <x.y.z>]" >&2; exit 1 ;;
esac