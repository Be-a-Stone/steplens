import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type ExportFormat } from "../api";
import { useModalClose } from "../useModalClose";

export type ExportResult = {
  dir: string;
  html: string;
  markdown: string;
  docx: string;
  pdf: string;
};

type Props = {
  id: string;
  onClose: () => void;
  toast: (t: string) => void;
  onExported?: (res: ExportResult) => void;
};

const formatLabel: Record<ExportFormat, string> = {
  html: "HTML 分享页",
  markdown: "Markdown",
  both: "HTML + Markdown",
  docx: "Word 文档（.docx）",
  pdf: "PDF（.pdf）",
};

export default function ExportDialog({ id, onClose, toast, onExported }: Props) {
  const [format, setFormat] = useState<ExportFormat>("html");
  const [busy, setBusy] = useState(false);
  const [defaultDir, setDefaultDir] = useState("");
  const { closing, close } = useModalClose(onClose, 160, () => !busy);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setDefaultDir(s.exportDir);
        if (s.exportFormat in formatLabel) setFormat(s.exportFormat);
      })
      .catch(() => {});
  }, []);

  const doExport = async (dir: string) => {
    if (!dir) return;
    setBusy(true);
    try {
      const res = await api.exportProject(id, dir, format);
      toast(`已导出 ${formatLabel[format]} 到 ${res.dir}`);
      onExported?.(res);
      close();
    } catch (e) {
      toast(`导出失败：${e}`);
    } finally {
      setBusy(false);
    }
  };

  const chooseAndExport = async () => {
    try {
      const picked = await open({
        directory: true,
        title: "选择导出文件夹",
        defaultPath: defaultDir || undefined,
      });
      if (!picked || Array.isArray(picked)) return;
      await doExport(picked as string);
    } catch (e) {
      toast(`选择目录失败：${e}`);
    }
  };

  return (
    <div
      className={`modal-back ${closing ? "closing" : ""}`}
      onClick={() => {
        if (!busy) close();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="导出文档"
        onClick={(e) => e.stopPropagation()}
      >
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
          <button className={format === "docx" ? "on" : ""} onClick={() => setFormat("docx")}>
            <b>Word 文档（.docx）</b>
            可直接在 Word / WPS 中编辑
          </button>
          <button className={format === "pdf" ? "on" : ""} onClick={() => setFormat("pdf")}>
            <b>PDF（.pdf）</b>
            版式固定，方便打印与分发
          </button>
        </div>
        {defaultDir && (
          <p className="export-default-hint">
            导出位置：<code>{defaultDir}</code>
          </p>
        )}
        <div className="modal-foot">
          <button className="btn ghost" onClick={close} disabled={busy}>
            取消
          </button>
          <button className="btn" onClick={chooseAndExport} disabled={busy}>
            选择其他文件夹…
          </button>
          <button className="btn primary" onClick={() => doExport(defaultDir)} disabled={busy || !defaultDir}>
            {busy ? "导出中…" : "导出到默认目录"}
          </button>
        </div>
      </div>
    </div>
  );
}