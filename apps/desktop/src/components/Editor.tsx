import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, type Document, type Rect, type Step } from "../api";
import ShotCanvas from "./ShotCanvas";
import ExportDialog from "./ExportDialog";

type Props = {
  id: string;
  recording: boolean;
  onBack: () => void;
  onStartRec: (id: string) => Promise<void>;
  onStopRec: () => Promise<void>;
  toast: (t: string) => void;
};

type Tool = "select" | "annotate" | "redact";

const kindLabel: Record<string, string> = {
  click: "点击",
  double_click: "双击",
  right_click: "右键",
  key_press: "快捷键",
  scroll: "滚动",
};

export default function Editor({ id, recording, onBack, onStartRec, onStopRec, toast }: Props) {
  const [doc, setDoc] = useState<Document | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [shots, setShots] = useState<Record<string, string>>({});
  const [showExport, setShowExport] = useState(false);
  const [starting, setStarting] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDialog, setAiDialog] = useState(false);
  const [aiMode, setAiMode] = useState<"overwrite" | "refine">("overwrite");
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{ dir: string } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);
  const docRef = useRef<Document | null>(null);

  docRef.current = doc;

  const load = useCallback(async () => {
    try {
      const d = await api.loadProject(id);
      setDoc(d);
      setActive((cur) => cur ?? d.steps[0]?.id ?? null);
    } catch (e) {
      toast(`打开失败：${e}`);
    }
  }, [id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  // 录制过程中，后端每有新步骤就刷新文档。
  useEffect(() => {
    const refresh = () => {
      api.loadProject(id).then((d) => {
        setDoc(d);
        setActive((cur) => cur ?? d.steps[0]?.id ?? null);
      });
    };
    window.addEventListener("sl-step-added", refresh);
    return () => window.removeEventListener("sl-step-added", refresh);
  }, [id]);

  // AI 文案：录制结束后后台生成，完成时刷新文档并提示。
  useEffect(() => {
    const unUp = listen("sl://ai-updated", () => {
      api
        .loadProject(id)
        .then((d) => setDoc(d))
        .catch(() => {});
    });
    const unSt = listen<{ type: string; changed?: number }>("sl://ai-status", (e) => {
      if (e.payload.type === "started") toast("正在用 AI 优化文案…");
      else if (e.payload.type === "done") {
        const n = e.payload.changed ?? 0;
        toast(n > 0 ? `AI 已更新 ${n} 个步骤` : "AI 文案无变化");
      }
    });
    return () => {
      unUp.then((f) => f());
      unSt.then((f) => f());
    };
  }, [id, toast]);

  // 按需加载截图。
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    (async () => {
      const missing = doc.steps
        .filter((s) => s.shot && !shots[s.shot.file])
        .map((s) => s.shot!.file);
      if (missing.length === 0) return;
      const entries: Record<string, string> = {};
      for (const file of missing) {
        try {
          entries[file] = await api.readShot(id, file);
        } catch {
          /* 忽略单张失败 */
        }
      }
      if (!cancelled) setShots((s) => ({ ...s, ...entries }));
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, id, shots]);

  const scheduleSave = useCallback(
    (next: Document) => {
      setDoc(next);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        api.saveProject(next).catch((e) => toast(`保存失败：${e}`));
      }, 400);
    },
    [toast],
  );

  const updateStep = (stepId: string, patch: Partial<Step>) => {
    if (!doc) return;
    const steps = doc.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
    scheduleSave({ ...doc, steps });
  };

  const reorder = (stepId: string, dir: -1 | 1) => {
    if (!doc) return;
    const idx = doc.steps.findIndex((s) => s.id === stepId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= doc.steps.length) return;
    const steps = [...doc.steps];
    [steps[idx], steps[target]] = [steps[target], steps[idx]];
    scheduleSave({ ...doc, steps });
  };

  const removeStep = (stepId: string) => {
    if (!doc) return;
    const steps = doc.steps.filter((s) => s.id !== stepId);
    scheduleSave({ ...doc, steps });
    setActive(steps[0]?.id ?? null);
  };

  // 拖拽排序：把被拖步骤插入到目标位置。
  const moveStep = (fromId: string, toId: string) => {
    if (!doc || fromId === toId) return;
    const from = doc.steps.findIndex((s) => s.id === fromId);
    const to = doc.steps.findIndex((s) => s.id === toId);
    if (from < 0 || to < 0) return;
    const steps = [...doc.steps];
    const [moved] = steps.splice(from, 1);
    steps.splice(to, 0, moved);
    scheduleSave({ ...doc, steps });
  };

  const onDropOn = (e: DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const src = dragId ?? e.dataTransfer.getData("text/plain");
    setDragId(null);
    setOverId(null);
    if (src) moveStep(src, targetId);
  };

  const onDraw = async (rect: Rect) => {
    if (!active) return;
    try {
      const next = tool === "redact"
        ? await api.addRedaction(id, active, rect)
        : await api.addAnnotation(id, active, rect, false);
      setDoc(next);
    } catch (e) {
      toast(`操作失败：${e}`);
    }
  };

  const clearMarks = async () => {
    if (!active) return;
    try {
      setDoc(await api.clearAnnotations(id, active));
    } catch (e) {
      toast(`清空失败：${e}`);
    }
  };

  const start = async () => {
    setStarting(true);
    try {
      await onStartRec(id);
      toast("录制已开始，去正常操作软件即可");
    } finally {
      setStarting(false);
    }
  };

  // 导出成功提示：5 秒内可点击，在文件管理器中打开导出目录。
  useEffect(() => {
    return () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    };
  }, []);

  const showExportNotice = (res: { dir: string }) => {
    setExportNotice({ dir: res.dir });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setExportNotice(null), 5000);
  };

  const locateExport = async () => {
    if (!exportNotice) return;
    try {
      await api.revealPath(exportNotice.dir);
    } catch (e) {
      toast(`打开失败：${e}`);
    }
    setExportNotice(null);
  };

  // 手动触发 AI 优化：按所选模式重写/润色所有步骤；失败回退规则文案（不中断）。
  const runAi = async (mode: "overwrite" | "refine") => {
    setAiDialog(false);
    setAiBusy(true);
    try {
      const n = await api.generateAiCopy(id, mode);
      const d = await api.loadProject(id);
      setDoc(d);
      toast(n > 0 ? `AI 已更新 ${n} 个步骤` : "AI 文案无变化");
    } catch (e) {
      toast(`AI 优化失败：${e}`);
    } finally {
      setAiBusy(false);
    }
  };

  if (!doc) {
    return (
      <div className="screen" style={{ alignItems: "center", justifyContent: "center", color: "var(--faint)" }}>
        正在打开…
      </div>
    );
  }

  const activeStep = doc.steps.find((s) => s.id === active) ?? null;
  const activeIdx = activeStep ? doc.steps.findIndex((s) => s.id === activeStep.id) + 1 : 0;
  const visibleCount = doc.steps.filter((s) => !s.hidden).length;

  return (
    <div className="screen">
      <div className="editor">
        {/* 左侧列表 */}
        <aside className="sidebar">
          <div className="side-head">
            <button className="back" onClick={onBack}>
              ← 全部文档
            </button>
            <input
              className="doc-title"
              value={doc.title}
              onChange={(e) => scheduleSave({ ...doc, title: e.target.value })}
              spellCheck={false}
            />
            <div className="side-sub">
              <span>{visibleCount} 个步骤</span>
              {doc.capture.appName && (
                <>
                  <span>·</span>
                  <span>{doc.capture.appName}</span>
                </>
              )}
            </div>
          </div>

          <div className="rec-bar">
            {recording ? (
              <button className="btn rec-btn danger" onClick={onStopRec}>
                <span className="rec-live">
                  <span className="pulse" /> 停止录制
                </span>
              </button>
            ) : (
              <button className="btn primary rec-btn" onClick={start} disabled={starting}>
                {starting ? "启动中…" : "● 开始录制"}
              </button>
            )}
          </div>

          {doc.steps.length > 0 && (
            <div className="steps-head">
              <span>步骤列表</span>
              <span className="steps-hint">拖动可排序</span>
            </div>
          )}

          <div
            className="steps"
            onDragOver={(e) => {
              // 保证空白/间隙区域也是合法放置目标，避免出现“禁止”光标。
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
            }}
            onDrop={(e) => {
              // 落在空白处：移动到列表末尾。
              if (dragId && doc.steps.length > 0) {
                e.preventDefault();
                moveStep(dragId, doc.steps[doc.steps.length - 1].id);
                setDragId(null);
                setOverId(null);
              }
            }}
          >
            {doc.steps.length === 0 ? (
              <div className="steps-empty">
                还没有步骤。
                <br />
                点击「开始录制」，然后正常操作要讲解的软件，
                <br />
                每一步点击都会自动记录。
              </div>
            ) : (
              doc.steps.map((s, i) => (
                <div
                  key={s.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", s.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragId(s.id);
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (overId !== s.id) setOverId(s.id);
                  }}
                  onDragLeave={() => {
                    if (overId === s.id) setOverId(null);
                  }}
                  onDrop={(e) => onDropOn(e, s.id)}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  className={`step-item ${active === s.id ? "active" : ""} ${
                    s.hidden ? "hidden-step" : ""
                  } ${dragId === s.id ? "dragging" : ""} ${
                    overId === s.id && dragId !== s.id ? "drag-over" : ""
                  }`}
                  onClick={() => setActive(s.id)}
                >
                  <span className="drag-handle" title="拖动排序">
                    ⋮⋮
                  </span>
                  <div className="thumb">
                    {s.shot && shots[s.shot.file] ? (
                      <img src={shots[s.shot.file]} alt="" draggable={false} />
                    ) : null}
                    <span className="n">{i + 1}</span>
                  </div>
                  <div className="txt">
                    <div className="t">
                      <span>{s.title || `步骤 ${i + 1}`}</span>
                      {s.kind === "key_press" && <span className="badge">{s.key}</span>}
                    </div>
                    <div className="d">{s.description || kindLabel[s.kind]}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* 右侧编辑区 */}
        <section className="canvas">
          <div className="canvas-head">
            {activeStep ? (
              <>
                <span className="step-index">步骤 {activeIdx}</span>
                <div className="chips" style={{ gap: 6 }}>
                  <button
                    className={`tool ${tool === "select" ? "on" : ""}`}
                    onClick={() => setTool("select")}
                  >
                    选择
                  </button>
                  <button
                    className={`tool ${tool === "annotate" ? "on" : ""}`}
                    onClick={() => setTool("annotate")}
                    disabled={!activeStep.shot}
                  >
                    框选标注
                  </button>
                  <button
                    className={`tool ${tool === "redact" ? "on" : ""}`}
                    onClick={() => setTool("redact")}
                    disabled={!activeStep.shot}
                  >
                    打码遮挡
                  </button>
                </div>
                <span className="spacer" />
                <button
                  className="tool"
                  onClick={() => updateStep(activeStep.id, { hidden: !activeStep.hidden })}
                >
                  {activeStep.hidden ? "取消隐藏" : "隐藏此步"}
                </button>
                <button className="tool" onClick={() => reorder(activeStep.id, -1)}>
                  ↑
                </button>
                <button className="tool" onClick={() => reorder(activeStep.id, 1)}>
                  ↓
                </button>
                <button className="tool danger" onClick={() => removeStep(activeStep.id)}>
                  删除
                </button>
                <button className="tool" onClick={() => setAiDialog(true)} disabled={aiBusy}>
                  {aiBusy ? "AI 优化中…" : "AI 优化文案"}
                </button>
                <button className="btn primary small" onClick={() => setShowExport(true)}>
                  导出
                </button>
              </>
            ) : (
              <>
                <span className="step-index">导出</span>
                <span className="spacer" />
                <button className="btn primary small" onClick={() => setShowExport(true)}>
                  导出文档
                </button>
              </>
            )}
          </div>

          <div className="canvas-scroll" style={{ flexDirection: "column", alignItems: "center" }}>
            {activeStep ? (
              <div style={{ width: "100%", display: "flex", justifyContent: "center" }}>
                <ShotCanvas
                  step={activeStep}
                  src={activeStep.shot ? shots[activeStep.shot.file] ?? null : null}
                  tool={tool}
                  onSubmit={onDraw}
                />
              </div>
            ) : (
              <div className="no-shot" style={{ maxWidth: 520 }}>
                选择左侧的一个步骤查看与编辑，或开始录制生成新步骤。
              </div>
            )}

            {activeStep && (
              <div style={{ width: "100%", maxWidth: 860, marginTop: 10 }} />
            )}
          </div>

          {activeStep && (
            <div className="detail">
              <div className="field">
                <label>步骤标题</label>
                <input
                  type="text"
                  value={activeStep.title}
                  onChange={(e) => updateStep(activeStep.id, { title: e.target.value })}
                  placeholder="例如：点击「导出」"
                />
              </div>
              <div className="field">
                <label>说明文字</label>
                <textarea
                  value={activeStep.description}
                  onChange={(e) => updateStep(activeStep.id, { description: e.target.value })}
                  placeholder="补充这步操作的上下文…"
                />
              </div>
              <div className="chips">
                {activeStep.target?.path && (
                  <span className="mini-note">控件：{activeStep.target.path}</span>
                )}
                <span className="mini-note right">
                  {(activeStep.manualAnnotations.length > 0 || activeStep.redactions.length > 0) && (
                    <button className="btn small ghost danger" onClick={clearMarks}>
                      清除所有手画标注与遮罩
                    </button>
                  )}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>

      {aiDialog && (
        <div className="modal-back" onClick={() => setAiDialog(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>AI 优化文案</h3>
            <p>选择优化方式：</p>
            <label className={`ai-mode ${aiMode === "overwrite" ? "on" : ""}`}>
              <input
                type="radio"
                checked={aiMode === "overwrite"}
                onChange={() => setAiMode("overwrite")}
              />
              <span className="ai-mode-body">
                <b>优化全文</b>
                <span className="ai-warn">该选项会自动让AI覆盖标题及所有文案，请选择谨慎</span>
              </span>
            </label>
            <label className={`ai-mode ${aiMode === "refine" ? "on" : ""}`}>
              <input
                type="radio"
                checked={aiMode === "refine"}
                onChange={() => setAiMode("refine")}
              />
              <span className="ai-mode-body">
                <b>在原有基础上优化</b>
                <span className="ai-mode-hint">
                  保留现有标题/说明作为上下文，让 AI 润色、补充，不整体覆盖。
                </span>
              </span>
            </label>
            <div className="modal-foot">
              <button className="btn ghost" onClick={() => setAiDialog(false)}>
                取消
              </button>
              <button className="btn primary" onClick={() => runAi(aiMode)}>
                开始优化
              </button>
            </div>
          </div>
        </div>
      )}

      {showExport && (
        <ExportDialog
          id={id}
          onClose={() => setShowExport(false)}
          toast={toast}
          onExported={showExportNotice}
        />
      )}

      {exportNotice && (
        <div
          className="export-notice"
          role="button"
          title="打开导出文件夹"
          onClick={locateExport}
        >
          <span className="export-notice-title">✓ 导出完成，点击定位</span>
          <small>{exportNotice.dir}</small>
        </div>
      )}
    </div>
  );
}