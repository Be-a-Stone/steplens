import { useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type Document, type ProjectSummary } from "../api";
import type { PluginDef } from "../plugins";
import { buildPluginOutput } from "../pluginTools";
import { useModalClose } from "../useModalClose";
import Icon from "./Icon";

type Props = {
  plugin: PluginDef;
  projects: ProjectSummary[];
  onClose: () => void;
  toast: (t: string) => void;
};

/// 插件运行器：选择文档 → 本地生成内容（或调用内置导出）→ 复制 / 保存 / 定位文件。
/// 所有处理都在本机完成，不调用 AI 自动操控、屏幕操控或 MCP 能力。
export default function PluginRunner({ plugin, projects, onClose, toast }: Props) {
  const [selectedId, setSelectedId] = useState<string>(() => projects[0]?.id ?? "");
  const [doc, setDoc] = useState<Document | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [defaultDir, setDefaultDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const { closing, close } = useModalClose(onClose, 160, () => !busy);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => setDefaultDir(s.exportDir))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDoc(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setSavedPath(null);
    api
      .loadProject(selectedId)
      .then((d) => {
        if (!cancelled) setDoc(d);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const isPdf = plugin.outputKind === "pdf";
  const output = useMemo(() => (doc ? buildPluginOutput(plugin, doc) : null), [plugin, doc]);

  const copyContent = async () => {
    if (!output?.content) return;
    try {
      await api.copyText(output.content);
      toast(`已复制${output.formatLabel}内容到剪贴板`);
    } catch (e) {
      toast(`复制失败：${e}`);
    }
  };

  const saveText = async (dir: string) => {
    if (!doc || !output?.content) return;
    if (!dir.trim()) {
      toast("请先选择保存目录");
      return;
    }
    setBusy(true);
    try {
      const path = await api.writePluginOutput(
        doc.id,
        dir,
        output.filename,
        output.content,
        true,
      );
      setSavedPath(path);
      toast(`已保存到 ${path}`);
    } catch (e) {
      toast(`保存失败：${e}`);
    } finally {
      setBusy(false);
    }
  };

  const exportPdf = async (dir: string) => {
    if (!doc) return;
    if (!dir.trim()) {
      toast("请先选择导出目录");
      return;
    }
    setBusy(true);
    try {
      const res = await api.exportProject(doc.id, dir, "pdf");
      setSavedPath(res.pdf);
      toast(`已导出 PDF 到 ${res.pdf}`);
    } catch (e) {
      toast(`导出 PDF 失败：${e}`);
    } finally {
      setBusy(false);
    }
  };

  const chooseDirAndRun = async () => {
    try {
      const picked = await open({
        directory: true,
        title: isPdf ? "选择 PDF 导出文件夹" : "选择插件输出文件夹",
        defaultPath: defaultDir || undefined,
      });
      if (!picked || Array.isArray(picked)) return;
      const dir = String(picked);
      if (isPdf) await exportPdf(dir);
      else await saveText(dir);
    } catch (e) {
      toast(`选择目录失败：${e}`);
    }
  };

  const runDefault = () => {
    if (isPdf) void exportPdf(defaultDir);
    else void saveText(defaultDir);
  };

  const revealSaved = async () => {
    if (!savedPath) return;
    try {
      await api.revealPath(savedPath);
    } catch (e) {
      toast(`打开文件夹失败：${e}`);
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
        className="modal plugin-runner"
        role="dialog"
        aria-modal="true"
        aria-label={plugin.name}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-icon">
            <Icon name={plugin.icon} size={18} />
          </span>
          <div>
            <h3>{plugin.name}</h3>
            <p>{plugin.desc}。全部在本机处理，不依赖 AI 自动操控，安装版与便携版均可使用。</p>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="plugin-empty">
            <Icon name="doc" size={22} />
            <p>还没有文档。请先手动录制或新建一份文档，再使用插件生成内容。</p>
          </div>
        ) : (
          <>
            <div className="plugin-runner-row">
              <label htmlFor="plugin-doc-select">选择文档</label>
              <select
                id="plugin-doc-select"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                disabled={busy}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title || "未命名文档"}（{p.stepCount} 步）
                  </option>
                ))}
              </select>
            </div>

            <div className="plugin-runner-row">
              <label>输出格式</label>
              <span className="plugin-format-badge">{plugin.formatLabel}</span>
              {output && <span className="plugin-summary">{output.summary}</span>}
            </div>

            {loadError ? (
              <div className="plugin-error">读取文档失败：{loadError}</div>
            ) : loading || !doc || !output ? (
              <div className="plugin-loading">正在读取文档…</div>
            ) : (
              <>
                {!isPdf && (
                  <div className="plugin-preview-block">
                    <div className="plugin-preview-head">
                      <span>生成内容预览</span>
                      <code>{output.filename}</code>
                    </div>
                    <pre className="plugin-preview-text">{output.content}</pre>
                  </div>
                )}
                {isPdf && (
                  <div className="plugin-pdf-summary">
                    <Icon name="folder" size={16} />
                    <span>
                      将导出为 PDF（<code>{output.filename}</code>），标注、打码与文字会合成进截图，截图同时复制到
                      <code>shots/</code>。
                    </span>
                  </div>
                )}

                <ul className="plugin-notes">
                  {output.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>

                {defaultDir && (
                  <p className="plugin-default-dir">
                    默认导出位置：<code>{defaultDir}</code>
                  </p>
                )}
                {savedPath && (
                  <div className="plugin-saved">
                    <Icon name="check" size={14} />
                    <span>
                      已保存：<code>{savedPath}</code>
                    </span>
                    <button className="btn small ghost" onClick={revealSaved}>
                      在文件夹中显示
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        <div className="modal-foot plugin-runner-foot">
          <button className="btn ghost" onClick={close} disabled={busy}>
            关闭
          </button>
          {projects.length > 0 && doc && output && (
            <>
              {!isPdf && (
                <button className="btn" onClick={copyContent} disabled={busy}>
                  <Icon name="doc" size={14} />
                  {output.copyLabel}
                </button>
              )}
              <button className="btn" onClick={chooseDirAndRun} disabled={busy}>
                选择文件夹…
              </button>
              <button
                className="btn primary"
                onClick={runDefault}
                disabled={busy || !defaultDir}
              >
                {busy ? "处理中…" : isPdf ? "导出 PDF 到默认目录" : "保存到默认目录"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
