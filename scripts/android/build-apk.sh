#!/usr/bin/env bash
# 构建 Android APK 并归档到 result/<版本>/StepLens_<版本>_android.apk。
#
#   bash scripts/android/build-apk.sh [版本号]
#
# 流程：npm run build -> 确保 @capacitor/android -> cap add/sync -> Gradle 打包。
# 工具链缺失（JDK / Android SDK）时给出明确缺口并退出 0，不生成任何文件。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MOBILE="$ROOT/apps/mobile"
RESULT="${STEPLENS_RESULT_DIR:-$HOME/Desktop/result}"
VERSION="${1:-$(bash "$ROOT/scripts/version.sh" show)}"
OUT="$RESULT/$VERSION"

say() { echo "[android] $*"; }

mkdir -p "$OUT"

if [ ! -d "$MOBILE" ]; then
  say "未找到移动端工程：$MOBILE"
  exit 1
fi

cd "$MOBILE"

if [ ! -d node_modules ]; then
  say "安装移动端依赖…"
  npm install
fi

say "web 构建（npm run build）"
npm run build

if ! node -e "require.resolve('@capacitor/android/package.json')" >/dev/null 2>&1; then
  say "安装 @capacitor/android…"
  npm install @capacitor/android@^7
fi

if [ ! -d android ]; then
  say "添加 Android 平台（npx cap add android）"
  npx cap add android
fi
say "同步 web 产物（npx cap sync android）"
npx cap sync android

# ---- 工具链检查 ----
JAVA_BIN="$(command -v java || true)"
if [ -z "$JAVA_BIN" ]; then
  say "缺少 JDK：未找到 java。安装 JDK 17/21 并配置 JAVA_HOME 后重试。"
  say "已完成：npm run build、cap add/sync；未生成 APK。"
  exit 0
fi

SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
if [ -z "$SDK" ]; then
  for d in \
    "${LOCALAPPDATA:-}/Android/Sdk" \
    "$HOME/AppData/Local/Android/Sdk" \
    "/c/Android/Sdk" \
    "/d/Android/Sdk"; do
    if [ -n "$d" ] && [ -d "$d" ]; then
      SDK="$d"
      break
    fi
  done
fi

if [ -z "$SDK" ] || [ ! -d "$SDK/platforms" ] || [ ! -d "$SDK/build-tools" ]; then
  say "缺少 Android SDK：未设置 ANDROID_HOME/ANDROID_SDK_ROOT，或缺少 platforms / build-tools。"
  say "请安装 Android SDK（Android Studio 或 cmdline-tools 均可）后重试。"
  say "已完成：npm run build、cap add/sync；未生成 APK。"
  exit 0
fi

export ANDROID_SDK_ROOT="$SDK"
export ANDROID_HOME="$SDK"
if [ -z "${JAVA_HOME:-}" ]; then
  # 由 java 可执行文件反推 JDK 根目录（…/bin/java -> …）。
  JAVA_REAL="$(readlink -f "$JAVA_BIN" 2>/dev/null || echo "$JAVA_BIN")"
  export JAVA_HOME="$(dirname "$(dirname "$JAVA_REAL")")"
fi
say "JDK：$("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"
say "SDK：$SDK"

cd "$MOBILE/android"
chmod +x ./gradlew

APK=""
say "Gradle assembleRelease"
if ./gradlew assembleRelease --no-daemon; then
  if [ -f "app/build/outputs/apk/release/app-release.apk" ]; then
    APK="app/build/outputs/apk/release/app-release.apk"
  elif [ -f "app/build/outputs/apk/release/app-release-unsigned.apk" ]; then
    # release 未配置签名：用本地密钥库 + apksigner 签名（不把密钥提交进仓库）。
    say "为 release APK 签名…"
    KEYSTORE="${STEPLENS_ANDROID_KEYSTORE:-$HOME/.android/steplens-release.keystore}"
    KS_PASS="${STEPLENS_ANDROID_KS_PASS:-steplens-release}"
    KS_ALIAS="${STEPLENS_ANDROID_KS_ALIAS:-steplens}"
    KEYTOOL="$JAVA_HOME/bin/keytool"
    APKSIGNER="$(ls "$SDK"/build-tools/*/apksigner.bat 2>/dev/null | sort | tail -1 || true)"
    ZIPALIGN="$(ls "$SDK"/build-tools/*/zipalign.exe 2>/dev/null | sort | tail -1 || true)"
    if [ -x "$KEYTOOL" ] || [ -f "$KEYTOOL.exe" ]; then
      if [ ! -f "$KEYSTORE" ]; then
        "$KEYTOOL" -genkeypair -keystore "$KEYSTORE" -alias "$KS_ALIAS" \
          -keyalg RSA -keysize 2048 -validity 10000 \
          -storepass "$KS_PASS" -keypass "$KS_PASS" \
          -dname "CN=StepLens, OU=StepLens, O=StepLens, L=Local, ST=Local, C=CN" >/dev/null 2>&1 || true
      fi
    fi
    if [ -f "$KEYSTORE" ] && [ -n "$APKSIGNER" ]; then
      SIGNED="app/build/outputs/apk/release/app-release-signed.apk"
      ALIGNED="app/build/outputs/apk/release/app-release-aligned.apk"
      SRC="app/build/outputs/apk/release/app-release-unsigned.apk"
      if [ -n "$ZIPALIGN" ]; then
        "$ZIPALIGN" -f 4 "$SRC" "$ALIGNED" >/dev/null && SRC="$ALIGNED"
      fi
      if "$APKSIGNER" sign --ks "$KEYSTORE" --ks-key-alias "$KS_ALIAS" \
          --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
          --out "$SIGNED" "$SRC" >/dev/null 2>&1; then
        APK="$SIGNED"
      fi
    fi
    if [ -z "$APK" ]; then
      say "release APK 未签名，且本机签名失败，回退 debug APK（可安装，测试用）。"
    fi
  fi
else
  say "assembleRelease 失败，尝试 assembleDebug。"
fi

if [ -z "$APK" ]; then
  say "Gradle assembleDebug"
  ./gradlew assembleDebug --no-daemon
  if [ -f "app/build/outputs/apk/debug/app-debug.apk" ]; then
    APK="app/build/outputs/apk/debug/app-debug.apk"
  fi
fi

if [ -z "$APK" ] || [ ! -f "$APK" ]; then
  say "Gradle 未产出 APK。"
  exit 1
fi

DEST="$OUT/StepLens_${VERSION}_android.apk"
cp -f "$APK" "$DEST"
say "APK：$DEST"
