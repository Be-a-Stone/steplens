import { useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type Document, type ProjectSummary } from "../api";
import type { PluginDef } from "../plugins";
import { buildPluginOutput, buildPublishGuide } from "../pluginTools";
import { useModalClose } from "../useModalClose";
import Icon from "./Icon";

type Props = {
  plugin: PluginDef;
  projects: ProjectSummary[];
  onClose: () => void;
  toast: (t: string) => void;
};

type Prepared = {
  dir: string;
  path: string;
  copied: boolean;
  previewed: boolean;
  openedEditor: boolean;
};

/// 插件运行器：选择文档 → 本地生成内容（或调用内置导出）→ 复制 / 保存 / 定位文件。
/// 对面向发布的平台，提供「发布准备」：保存发布包、复制正文/打开本地预览并打开平台编辑器；
/// 全程由用户确认并手动登录、上传截图和点击发布，不保存 Cookie、不自动发布，
/// 也不调用 AI 自动操控、屏幕操控或 MCP 能力。
export default function PluginRunner({ plugin, projects, onClose, toast }: Props) {
  const [selectedId, setSelectedId] = useState<string>(() => projects[0]?.id ?? "");
  const [doc, setDoc] = useState<Document | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [defaultDir, setDefaultDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [publishConfirmed, setPublishConfirmed] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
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
    setPrepared(null);
    setPublishConfirmed(false);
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
  const publish = plugin.publish;
  const output = useMemo(() => (doc ? buildPluginOutput(plugin, doc) : null), [plugin, doc]);
  const publishGuide = useMemo(
    () => (doc && output && publish ? buildPublishGuide(plugin, doc, output) : ""),
    [plugin, doc, output, publish],
  );

  const copyContent = async () => {
    if (!output?.content) return;
    try {
      await api.copyText(output.content);
      toast(`已复制${output.formatLabel}内容到剪贴板`);
    } catch (e) {
      toast(`复制失败：${e}`);
    }
  };

  const writePackage = async (dir: string): Promise<string> => {
    if (!doc || !output?.content) throw new Error("当前文档没有可输出内容");
    if (!dir.trim()) throw new Error("请先选择保存目录");
    const path = await api.writePluginOutput(doc.id, dir, output.filename, output.content, true);
    if (publish && publishGuide) {
      await api.writePluginOutput(doc.id, dir, "发布说明.txt", publishGuide, false);
    }
    return path;
  };

  const saveText = async (dir: string) => {
    if (!doc || !output?.content) return;
    setBusy(true);
    try {
      const path = await writePackage(dir);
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

  const preparePublish = async () => {
    if (!publish || !doc || !output?.content || !publishConfirmed) return;
    if (!defaultDir.trim()) {
      toast("请先在设置中配置默认导出位置");
      return;
    }
    setBusy(true);
    try {
      const path = await writePackage(defaultDir);
      setSavedPath(path);
      let copied = false;
      let previewed = false;
      let openedEditor = false;

      if (publish.action === "clipboard-open") {
        await api.copyText(output.content);
        copied = true;
      } else if (publish.action === "preview-open") {
        await api.openPath(path);
        previewed = true;
      }
      if (publish.editorUrl && publish.openEditorAfter !== false) {
        await api.openExternal(publish.editorUrl);
        openedEditor = true;
      }

      setPrepared({ dir: defaultDir, path, copied, previewed, openedEditor });
      const parts: string[] = [];
      if (copied) parts.push("正文已复制到剪贴板");
      if (previewed) parts.push("已打开本地 HTML 预览");
      if (openedEditor) parts.push(`已打开 ${publish.platform} 编辑器`);
      parts.push("发布包已保存");
      toast(parts.join(" · "));
    } catch (e) {
      toast(`发布准备失败：${e}`);
    } finally {
      setBusy(false);
    }
  };

  const openPlatform = async () => {
    if (!publish?.editorUrl) return;
    try {
      await api.openExternal(publish.editorUrl);
      toast(`已在浏览器打开 ${publish.platform}`);
    } catch (e) {
      toast(`打开平台失败：${e}`);
    }
  };

  const openSavedPreview = async () => {
    if (!savedPath) return;
    try {
      await api.openPath(savedPath);
    } catch (e) {
      toast(`打开预览失败：${e}`);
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
        <div className="modal-head plugin-runner-head">
          <span className="modal-icon plugin-hero-icon">
            <Icon name={plugin.icon} size={20} />
          </span>
          <div className="plugin-hero-main">
            <div className="plugin-hero-title">
              <h3>{plugin.name}</h3>
              {publish ? (
                <span className={`plugin-publish-mode ${publish.mode}`}>{publish.modeLabel}</span>
              ) : (
                <span className="plugin-publish-mode local">本地工具</span>
              )}
            </div>
            <p>{plugin.desc}。全部在本机处理，不依赖 AI 自动操控，安装版与便携版均可使用。</p>
            <div className="plugin-hero-badges">
              <span>
                <Icon name="check" size={11} /> 本地处理
              </span>
              <span>
                <Icon name="check" size={11} /> 不保存 Cookie / 凭据
              </span>
              <span>
                <Icon name="check" size={11} /> 安装版 + 便携版通用
              </span>
            </div>
          </div>
        </div>

        <ul className="plugin-highlights" aria-label="功能亮点">
          {plugin.highlights.map((h) => (
            <li key={h}>
              <Icon name="check" size={12} />
              <span>{h}</span>
            </li>
          ))}
        </ul>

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
              {publish && (
                <span className={`plugin-publish-badge ${publish.mode}`}>{publish.modeLabel}</span>
              )}
              {output && <span className="plugin-summary">{output.summary}</span>}
            </div>

            {loadError ? (
              <div className="plugin-error">读取文档失败：{loadError}</div>
            ) : loading || !doc || !output ? (
              <div className="plugin-loading">正在读取文档…</div>
            ) : (
              <>
                {!publish && plugin.usageSteps && plugin.usageSteps.length > 0 && (
                  <section className="plugin-usage-box" aria-label="使用流程">
                    <div className="plugin-usage-title">使用流程</div>
                    <ol className="plugin-usage-steps">
                      {plugin.usageSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </section>
                )}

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

                {publish && output.content && (
                  <section className="plugin-publish-box" aria-label={`发布到${publish.platform}`}>
                    <div className="plugin-publish-head">
                      <div className="plugin-publish-title">
                        <b>快速发布到 {publish.platform}</b>
                        <span className={`plugin-publish-mode ${publish.mode}`}>
                          {publish.modeLabel}
                        </span>
                      </div>
                      <p>{publish.capability}</p>
                    </div>
                    <ol className="plugin-publish-steps">
                      {publish.steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                    <label className="plugin-confirm">
                      <input
                        type="checkbox"
                        checked={publishConfirmed}
                        onChange={(e) => setPublishConfirmed(e.target.checked)}
                        disabled={busy}
                      />
                      <span>{publish.confirmText}</span>
                    </label>
                    <div className="plugin-publish-actions">
                      <button
                        className="btn primary"
                        onClick={preparePublish}
                        disabled={busy || !publishConfirmed || !defaultDir}
                      >
                        <Icon name="export" size={14} />
                        {busy ? "准备中…" : publish.actionLabel}
                      </button>
                      {publish.editorUrl && (
                        <button className="btn small ghost" onClick={openPlatform} disabled={busy}>
                          {publish.openLabel}
                        </button>
                      )}
                      {publish.action === "preview-open" && savedPath && (
                        <button
                          className="btn small ghost"
                          onClick={openSavedPreview}
                          disabled={busy}
                        >
                          再次打开 HTML 预览
                        </button>
                      )}
                    </div>
                    {prepared && (
                      <div className="plugin-prepared">
                        <Icon name="check" size={14} />
                        <div>
                          <b>发布准备完成</b>
                          <span>
                            {prepared.copied && "正文已复制到剪贴板；"}
                            {prepared.previewed && "已在浏览器打开本地 HTML 预览；"}
                            {prepared.openedEditor && `${publish.platform} 编辑器已打开；`}
                            发布包位于 <code>{prepared.dir}</code>，请按上方步骤完成上传与发布。
                          </span>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                <div className="plugin-section-label">注意事项</div>
                <ul className="plugin-notes">
                  {output.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>

                {plugin.faq && plugin.faq.length > 0 && (
                  <details className="plugin-faq">
                    <summary>常见问题（{plugin.faq.length}）</summary>
                    <div className="plugin-faq-list">
                      {plugin.faq.map((item, i) => (
                        <div key={i} className="plugin-faq-item">
                          <b>{item.q}</b>
                          <p>{item.a}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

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
                    {savedPath.toLowerCase().endsWith(".html") && (
                      <button className="btn small ghost" onClick={openSavedPreview}>
                        打开预览
                      </button>
                    )}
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
