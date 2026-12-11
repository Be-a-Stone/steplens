#!/usr/bin/env bash
# 打包应用，优先使用稳定的本地签名身份，使 TCC 授权跨重建保留。
#
# - 若已安装 "StepLens Local Signing"（由 scripts/setup-signing.sh 创建），
#   用证书签名：DR 基于证书根哈希，重建不会让授权失效。
# - 否则回退到 ad-hoc 签名（仍可打包运行，但每次重建需在系统设置重新授权）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP="$ROOT/apps/desktop"
IDENTITY="StepLens Local Signing"

# 注意：自签名证书不受信任时不出现在 `find-identity -v` 的"有效身份"列表里，
# 但 codesign 依然能用它签名（DR 基于证书根哈希，稳定）。故这里用不带 -v 的查询。
if security find-identity 2>/dev/null | grep -q "\"$IDENTITY\""; then
  echo "使用稳定签名身份：$IDENTITY"
  export APPLE_SIGNING_IDENTITY="$IDENTITY"
else
  echo "未找到稳定签名身份，将使用 ad-hoc 签名。" 1>&2
  echo "  如需避免每次重建后重新授权，请先运行：bash scripts/setup-signing.sh" 1>&2
  export APPLE_SIGNING_IDENTITY="-"
fi

cd "$DESKTOP"
exec npx tauri build "$@"