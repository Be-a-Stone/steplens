import type { CapacitorConfig } from "@capacitor/cli";

/// Capacitor 原生壳配置：先 `npm run build` 产出 dist，再 `npx cap sync`。
const config: CapacitorConfig = {
  appId: "com.steplens.mobile",
  appName: "StepLens",
  webDir: "dist",
};

export default config;
