# StepLens Mobile

StepLens 的移动端版本，独立于桌面端（`apps/desktop`）与核心库（`core`）。

## 技术栈

- **Capacitor 7**：把 Web 应用封装为 iOS / Android 原生壳，不复用 Tauri。
- **React 19 + Vite + TypeScript**：与桌面端同一套 React 与设计语言，便于视觉对齐。
- **localStorage 数据层**：移动端暂无屏幕录制，内置示例文档与设置；接口形态贴近桌面端，后续可替换为 REST 或原生插件。

## 目录

```
apps/mobile/
  src/
    App.tsx                 路由 / 主题 / toast / 底部导航
    api.ts                  类型 + localStorage 数据层
    theme.ts                浅色 / 深色 / 跟随系统
    styles.css              与桌面端一致的 token 与移动端布局
    components/
      HomeScreen.tsx        文档首页（模式切换 / 新建 / 最近文档）
      EditorScreen.tsx      编辑器（步骤 / 画布 / 标注 / 导出）
      SettingsScreen.tsx    设置分类与表单
      ShotCanvas.tsx        截图画布与圈选 / 打码 / 文字叠加
      Icon.tsx / Logo.tsx   复用桌面端图标与品牌标志
```

## 本地运行

```bash
cd apps/mobile
npm install
npm run dev        # http://127.0.0.1:1520
```

浏览器中已按手机单列布局渲染（宽度 ≥560px 时居中显示手机壳）。

## 构建与原生封装

```bash
npm run build      # tsc + vite build，产物在 dist/
npx cap add android    # 或 ios（需要在对应原生工具链环境）
npx cap sync
npx cap open android   # 需要 Android Studio / JDK
```

原生打包需要本机安装 Android Studio（Android）或 Xcode（iOS）；纯 Web 构建与页面验证不需要。

## 发版归档

产物统一归档到 `~/Desktop/result/<版本号>/`：

```bash
# Windows（安装包 + 便携版）
cd apps/desktop && npm run package:win

# Android APK（需 JDK + Android SDK）
cd apps/mobile && npm run apk:android
```

Android 脚本会依次执行 `npm run build` → `cap add/sync android` → `./gradlew assembleRelease`（release 未签名时回退到 debug APK），并复制为
`~/Desktop/result/<版本号>/StepLens_<版本号>_android.apk`。若缺少 JDK / Android SDK，会明确报告缺口且不生成 APK。
