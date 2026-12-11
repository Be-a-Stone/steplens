import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import Overlay from "./components/Overlay";
import "./styles.css";

let isOverlay = false;
try {
  isOverlay = getCurrentWindow().label === "overlay";
} catch {
  /* 非 Tauri 环境（如纯浏览器预览）按主界面处理 */
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isOverlay ? <Overlay /> : <App />}
  </React.StrictMode>,
);