#!/usr/bin/env bash
# 一次性创建并安装本地自签名代码签名身份 "StepLens Local Signing"。
#
# 为什么需要它：
#   默认 ad-hoc 签名（identity "-"）的 designated requirement 是裸 CDHash，
#   每次重建二进制 CDHash 都会变，TCC 里记录的屏幕录制/辅助功能/输入监控授权
#   就随之失效——表现为"系统设置里已开启，应用内仍判定未授权"。
#   用固定证书签名后，DR 变为 "certificate root = H"<证书根哈希>""，
#   跨重建保持稳定，TCC 授权可以一直有效。
#
# 幂等：已存在该身份时直接跳过。
set -euo pipefail

IDENTITY="StepLens Local Signing"
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"

if security find-identity 2>/dev/null | grep -q "\"$IDENTITY\""; then
  echo "签名身份已存在：$IDENTITY"
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cat > "$WORK/cert.conf" <<'EOF'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = StepLens Local Signing
O = StepLens
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
EOF

echo "生成自签名证书..."
openssl req -x509 -newkey rsa:2048 -keyout "$WORK/key.pem" -out "$WORK/cert.pem" \
  -days 3650 -nodes -config "$WORK/cert.conf" >/dev/null 2>&1
openssl pkcs12 -export -out "$WORK/identity.p12" -inkey "$WORK/key.pem" -in "$WORK/cert.pem" \
  -passout pass:steplens -name "$IDENTITY" >/dev/null 2>&1

echo "导入到登录钥匙串..."
security import "$WORK/identity.p12" -k "$KEYCHAIN" -P steplens -T /usr/bin/codesign >/dev/null
# 让 codesign 无需每次弹窗即可使用该私钥
security set-key-partition-list -S apple-tool:,apple: -k "" "$KEYCHAIN" >/dev/null 2>&1 || \
  echo "提示：若签名时弹出钥匙串授权，请选择"始终允许"。"

echo "完成。签名身份：$IDENTITY"