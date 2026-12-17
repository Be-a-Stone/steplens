#!/usr/bin/env bash
# 版本号管理：三处保持一致（根 Cargo.toml workspace、package.json、tauri.conf.json）。
#
#   ./scripts/version.sh                  # 查看当前版本
#   ./scripts/version.sh bump             # patch +1（默认）
#   ./scripts/version.sh bump minor       # minor +1
#   ./scripts/version.sh bump major       # major +1
#   ./scripts/version.sh bump preview     # 预览号 +1（1.0.0-preview.1 -> 1.0.0-preview.2）
#   ./scripts/version.sh bump beta        # 进入 / 递增 Beta（1.0.0-preview.N -> 1.0.0-beta.1，1.0.0-beta.1 -> 1.0.0-beta.2）
#   ./scripts/version.sh bump release     # 去掉预发布后缀（1.0.0-preview.N / 1.0.0-beta.N -> 1.0.0）
#   ./scripts/version.sh set 1.0.0-beta.1  # 直接指定
#
# 版本阶段约定：
#   - 测试版：0.x.y（0.1.0 – 0.9.0），功能探索与验证阶段。
#   - 预览版：1.0.0-preview.N（语义化预发布版本）；预览期用 `bump preview` 递增。
#   - Beta 版：1.0.0-beta.N；预览阶段结束后用 `bump beta` 进入并递增 Beta 序号。
#   - 正式版：去掉预发布后缀后的 1.0.0 及以后。
#
# 打包时版本号会体现在安装包 / APK 文件名与 Release tag 中。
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
  local base="${cur%%-*}"
  local pre=""
  if [ "$base" != "$cur" ]; then pre="${cur#*-}"; fi
  local major minor patch
  IFS='.' read -r major minor patch <<< "$base"
  case "$kind" in
    preview)
      if [[ "$pre" =~ ^preview\.([0-9]+)$ ]]; then
        echo "$base-preview.$((BASH_REMATCH[1] + 1))"
      else
        echo "$base-preview.1"
      fi
      ;;
    beta)
      if [[ "$pre" =~ ^beta\.([0-9]+)$ ]]; then
        echo "$base-beta.$((BASH_REMATCH[1] + 1))"
      else
        echo "$base-beta.1"
      fi
      ;;
    pre*)
      if [[ "$pre" =~ ^preview\.([0-9]+)$ ]]; then
        echo "$base-preview.$((BASH_REMATCH[1] + 1))"
      else
        echo "$base-preview.1"
      fi
      ;;
    release)
      if [ -n "$pre" ]; then echo "$base"; else echo "$cur"; fi
      ;;
    patch)
      if [ -n "$pre" ]; then echo "$base"; else echo "$major.$minor.$((patch + 1))"; fi
      ;;
    minor) echo "$major.$((minor + 1)).0" ;;
    major) echo "$((major + 1)).0.0" ;;
    *) echo "未知类型：$kind（可选 patch|minor|major|preview|beta|release）" >&2; exit 1 ;;
  esac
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
    [ -n "${2:-}" ] || { echo "用法：$0 set <x.y.z[-preview.N|-beta.N]>" >&2; exit 1; }
    write_all "$2"
    echo "版本号设为 $2" 1>&2
    ;;
  *) echo "用法：$0 [show|bump [patch|minor|major|preview|beta|release]|set <version>]" >&2; exit 1 ;;
esac
