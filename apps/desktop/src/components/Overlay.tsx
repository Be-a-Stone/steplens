import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../api";

/// 录制悬浮窗：显示状态 + 停止按钮。窗口本身已排除出截图/录制。
export default function Overlay() {
  const [stopping, setStopping] = useState(false);
  const [note, setNote] = useState("正在记录你的操作…");

  useEffect(() => {
    const un = listen<{ type: string; message?: string }>("sl://recording-status", (e) => {
      const p = e.payload;
      if ((p.type === "status" || p.type === "error") && p.message) setNote(p.message);
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  const stop = async () => {
    setStopping(true);
    try {
      await api.stopRecording();
    } catch {
      setStopping(false);
    }
  };

  return (
    <div className="overlay">
      <span className="overlay-dot" />
      <div className="overlay-text">
        <b>录制中</b>
        <span>{note}</span>
      </div>
      <button className="overlay-stop" onClick={stop} disabled={stopping}>
        {stopping ? "…" : "停止"}
      </button>
    </div>
  );
}