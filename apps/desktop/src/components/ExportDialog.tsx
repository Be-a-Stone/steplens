import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";

type Props = {
  id: string;
  onClose: () => void;
  toast: (t: string) => void;
};

type Format = "html" | "markdown" | "both";

export default function ExportDialog({ id, onClose, toast }: Props) {
  const [format, setFormat] = useState<Format>("html");
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const dir = await open({ directory: true, title: "选择导出文件夹" });
    if (!dir || Array.isArray(dir)) return;
    setBusy(true);
    try {
      const res = await api.exportProject(id, dir, format);
      const what =
        format === "html" ? "HTML 分享页" : format === "markdown" ? "Markdown" : "HTML + Markdown";
      toast(`已导出${what}到 ${res.dir}`);
      onClose();
    } catch (e) {
      toast(`导出失败：${e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>导出文档</h3>
        <p>截图会一并复制到所选文件夹的 shots/ 目录，导出结果可直接分发或上传内网。</p>
        <div className="seg">
          <button className={format === "html" ? "on" : ""} onClick={() => setFormat("html")}>
            <b>HTML 分享页</b>
            单文件网页，适合直接发给同事
          </button>
          <button
            className={format === "markdown" ? "on" : ""}
            onClick={() => setFormat("markdown")}
          >
            <b>Markdown</b>
            便于编辑与二次排版
          </button>
          <button className={format === "both" ? "on" : ""} onClick={() => setFormat("both")}>
            <b>两者都要</b>
            同时生成 HTML 与 Markdown
          </button>
        </div>
        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn primary" onClick={run} disabled={busy}>
            {busy ? "导出中…" : "选择文件夹并导出"}
          </button>
        </div>
      </div>
    </div>
  );
}