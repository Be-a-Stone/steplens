import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import Overlay from "./components/Overlay";
import Annotator from "./components/Annotator";
import "./styles.css";
import "./workbench/workbench.css";

async function boot() {
  // 非 Tauri 环境（普通浏览器）才加载预览兼容层；真实 Tauri 运行时跳过。
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (!isTauri) {
    const { setupBrowserPreview } = await import("./preview/setup");
    await setupBrowserPreview();
  }

  let windowLabel = "main";
  try {
    windowLabel = getCurrentWindow().label;
  } catch {
    /* 非 Tauri 且未安装 mock 时按主界面处理 */
  }

  if (windowLabel === "overlay") {
    document.documentElement.classList.add("overlay-window");
  }

  const root =
    windowLabel === "overlay" ? <Overlay /> : windowLabel === "annotator" ? <Annotator /> : <App />;

  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>{root}</React.StrictMode>,
  );
}

void boot();