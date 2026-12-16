import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, type Document, type Rect, type Step, type TextAnnotation } from "../api";
import ShotCanvas from "./ShotCanvas";
import ExportDialog from "./ExportDialog";
import Icon, { type IconName } from "./Icon";
import Logo from "./Logo";
import { useModalClose } from "../useModalClose";

type Props = {
  id: string;
  recording: boolean;
  onBack: () => void;
  onStartRec: (id: string) => Promise<void>;
  onStopRec: () => Promise<void>;
  toast: (t: string) => void;
};

type Tool = "select" | "annotate" | "redact" | "text";

const kindLabel: Record<string, string> = {
  click: "点击",
  double_click: "双击",
  right_click: "右键",
  key_press: "快捷键",
  scroll: "滚动",
  multi_select: "多选",
  text_select: "选中文字",
  zoom: "缩放",
  drag: "拖动",
};

const kindIcon: Record<string, IconName> = {
  click: "cursor",
  double_click: "cursor",
  right_click: "cursor",
  key_press: "keyboard",
  scroll: "scroll",
  multi_select: "check",
  text_select: "text",
  zoom: "monitor",
  drag: "crop",
};

const STATE_LABEL: Record<string, string> = {
  checked: "已勾选",
  unchecked: "未勾选",
  indeterminate: "部分勾选",
  selected: "已选中",
  deselected: "已取消选中",
};

const ZOOM_DIRECTION: Record<string, string> = {
  in: "放大",
  out: "缩小",
  reset: "重置缩放",
};

const ZOOM_METHOD: Record<string, string> = {
  "ctrl+wheel": "Ctrl + 滚轮",
  pinch: "触控板捏合",
  shortcut: "快捷键",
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
  const aiModal = useModalClose(() => setAiDialog(false));
  const [textDialog, setTextDialog] = useState<{ x: number; y: number } | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const textModal = useModalClose(() => setTextDialog(null));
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
        saveTimer.current = null;
        api.saveProject(next).catch((e) => toast(`保存失败：${e}`));
      }, 400);
    },
    [toast],
  );

  // 立即冲刷未落盘的编辑（失焦 / 离开编辑器时调用）。
  const flushSave = useCallback(() => {
    if (!saveTimer.current) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const d = docRef.current;
    if (d) api.saveProject(d).catch((e) => toast(`保存失败：${e}`));
  }, [toast]);

  // 组件卸载时兜底保存，避免防抖窗口内离开导致丢改动。
  useEffect(() => {
    return () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
        const d = docRef.current;
        if (d) api.saveProject(d).catch(() => {});
      }
    };
  }, []);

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
      const next =
        tool === "redact"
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

  // 文字标注的增删改：统一走 updateStep → 防抖保存。
  const editTexts = (updater: (list: TextAnnotation[]) => TextAnnotation[]) => {
    if (!doc || !active) return;
    const step = doc.steps.find((s) => s.id === active);
    if (!step) return;
    updateStep(step.id, { textAnnotations: updater(step.textAnnotations ?? []) });
  };

  const placeText = (x: number, y: number) => {
    setTextDraft("");
    setTextDialog({ x, y });
  };

  const confirmText = () => {
    const text = textDraft.trim();
    if (!text) {
      toast("请输入文字内容");
      return;
    }
    const pos = textDialog ?? { x: 0.5, y: 0.5 };
    editTexts((list) => [
      ...list,
      { id: `t-${Date.now()}`, text, x: pos.x, y: pos.y, size: 0.03 },
    ]);
    textModal.close();
    setTool("select");
  };

  const moveText = (tid: string, x: number, y: number) => {
    editTexts((list) => list.map((t) => (t.id === tid ? { ...t, x, y } : t)));
  };

  const changeText = (tid: string, text: string) => {
    editTexts((list) => list.map((t) => (t.id === tid ? { ...t, text } : t)));
  };

  const removeText = (tid: string) => {
    editTexts((list) => list.filter((t) => t.id !== tid));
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
    aiModal.close();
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
      <div className="screen loading-screen">
        <div className="loading-box">正在打开文档…</div>
      </div>
    );
  }

  const activeStep = doc.steps.find((s) => s.id === active) ?? null;
  const activeIdx = activeStep ? doc.steps.findIndex((s) => s.id === activeStep.id) + 1 : 0;
  const visibleCount = doc.steps.filter((s) => !s.hidden).length;

  return (
    <div className="screen editor-screen">
      <div className="editor">
        {/* 左侧列表 */}
        <aside className="sidebar">
          <div className="side-head">
            <div className="side-top">
              <button
                className="back with-icon"
                onClick={() => {
                  flushSave();
                  onBack();
                }}
              >
                <Icon name="arrowLeft" size={15} />
                全部文档
              </button>
              <span className="brand-mini" title="StepLens">
                <Logo size={20} />
              </span>
            </div>
            <input
              className="doc-title"
              value={doc.title}
              onChange={(e) => scheduleSave({ ...doc, title: e.target.value })}
              onBlur={flushSave}
              spellCheck={false}
              placeholder="未命名文档"
            />
            <div className="doc-meta">
              <span className="chip">{visibleCount} 步</span>
              {doc.capture.appName && <span className="chip subtle">{doc.capture.appName}</span>}
            </div>
          </div>

          <div className="rec-bar">
            {recording ? (
              <button className="btn rec-btn danger with-icon" onClick={onStopRec}>
                <span className="rec-live">
                  <span className="pulse" /> 停止录制
                </span>
              </button>
            ) : (
              <button className="btn primary rec-btn with-icon" onClick={start} disabled={starting}>
                <Icon name="play" size={15} />
                {starting ? "启动中…" : "开始录制"}
              </button>
            )}
          </div>

          <div className="steps-head">
            <span>步骤列表</span>
            <span className="steps-hint">{doc.steps.length > 0 ? "拖动可排序" : "暂无步骤"}</span>
          </div>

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
                <Icon name="scroll" size={30} />
                <p>还没有步骤</p>
                <span>点击「开始录制」，每一步点击都会自动记录。</span>
              </div>
            ) : (
              doc.steps.map((s, i) => (
                <div
                  key={s.id}
                  draggable
                  role="button"
                  tabIndex={0}
                  aria-pressed={active === s.id}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActive(s.id);
                    }
                  }}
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
                    <Icon name="grip" size={14} />
                  </span>
                  <span className="step-num">{i + 1}</span>
                  <div className="thumb">
                    {s.shot && shots[s.shot.file] ? (
                      <img
                        src={shots[s.shot.file]}
                        alt=""
                        draggable={false}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="thumb-empty">
                        <Icon name="image" size={16} />
                      </div>
                    )}
                  </div>
                  <div className="txt">
                    <div className="t">
                      <span className="kind-icon">
                        <Icon name={kindIcon[s.kind] ?? "cursor"} size={13} />
                      </span>
                      <span className="step-title">{s.title || `步骤 ${i + 1}`}</span>
                      {s.kind === "key_press" && <span className="badge">{s.key}</span>}
                      {s.hidden && <span className="badge muted">已隐藏</span>}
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
            <div className="canvas-title">
              {activeStep ? (
                <>
                  <span className="step-index">步骤 {activeIdx}</span>
                  <span className="canvas-sub">
                    {activeStep.title || kindLabel[activeStep.kind]}
                  </span>
                </>
              ) : (
                <span className="step-index">预览</span>
              )}
            </div>
            <span className="spacer" />

            <button className="tool ai-tool" onClick={() => setAiDialog(true)} disabled={aiBusy}>
              <Icon name="sparkles" size={15} />
              {aiBusy ? "优化中…" : "AI 优化"}
            </button>
            <button className="btn primary small with-icon" onClick={() => setShowExport(true)}>
              <Icon name="export" size={15} />
              导出
            </button>
          </div>

          {activeStep && (
            <div className="canvas-toolbar">
              <div className="tool-group">
                <button
                  className={`tool ${tool === "select" ? "on" : ""}`}
                  title="选择"
                  onClick={() => setTool("select")}
                >
                  <Icon name="cursor" size={15} />
                </button>
                <button
                  className={`tool ${tool === "annotate" ? "on" : ""}`}
                  title="框选标注"
                  onClick={() => setTool("annotate")}
                  disabled={!activeStep.shot}
                >
                  <Icon name="crop" size={15} />
                  框选
                </button>
                <button
                  className={`tool ${tool === "redact" ? "on" : ""}`}
                  title="打码遮挡"
                  onClick={() => setTool("redact")}
                  disabled={!activeStep.shot}
                >
                  <Icon name="blur" size={15} />
                  打码
                </button>
                <button
                  className={`tool ${tool === "text" ? "on" : ""}`}
                  title="添加文字标注"
                  onClick={() => setTool("text")}
                  disabled={!activeStep.shot}
                >
                  <Icon name="text" size={15} />
                  文字
                </button>
              </div>

              <div className="tool-group">
                <button
                  className="tool icon-only"
                  title={activeStep.hidden ? "取消隐藏" : "隐藏此步"}
                  onClick={() => updateStep(activeStep.id, { hidden: !activeStep.hidden })}
                >
                  <Icon name="eyeOff" size={15} />
                </button>
                <button
                  className="tool icon-only"
                  title="上移"
                  onClick={() => reorder(activeStep.id, -1)}
                >
                  <Icon name="chevronUp" size={15} />
                </button>
                <button
                  className="tool icon-only"
                  title="下移"
                  onClick={() => reorder(activeStep.id, 1)}
                >
                  <Icon name="chevronDown" size={15} />
                </button>
                <button
                  className="tool icon-only danger"
                  title="删除此步"
                  onClick={() => removeStep(activeStep.id)}
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          )}

          <div className="canvas-scroll">
            {activeStep ? (
              <div className="canvas-stage">
                <ShotCanvas
                  step={activeStep}
                  src={activeStep.shot ? shots[activeStep.shot.file] ?? null : null}
                  tool={tool}
                  onSubmit={onDraw}
                  onPlaceText={placeText}
                  onMoveText={moveText}
                />
              </div>
            ) : (
              <div className="no-shot">
                <Icon name="image" size={28} />
                <p>选择左侧的一个步骤查看与编辑，或开始录制生成新步骤。</p>
              </div>
            )}
          </div>

        </section>

        {/* 右侧详情栏 */}
        <aside className="detail">
          <div className="detail-head">
            <span className="detail-index">
              <span className="tiny-card-icon" />
              <strong>步骤详情</strong>
            </span>
            {activeStep && (
              <span className="detail-number">
                {String(activeIdx).padStart(2, "0")} / {String(doc.steps.length).padStart(2, "0")}
              </span>
            )}
          </div>
          {activeStep ? (
            <div className="detail-scroll" key={activeStep.id}>
              <div className="detail-fields">
                <div className="field">
                  <label>步骤标题</label>
                  <input
                    type="text"
                    value={activeStep.title}
                    onChange={(e) => updateStep(activeStep.id, { title: e.target.value })}
                    onBlur={flushSave}
                    placeholder="例如：点击「导出」"
                  />
                </div>
                <div className="field">
                  <label>说明文字</label>
                  <textarea
                    value={activeStep.description}
                    onChange={(e) => updateStep(activeStep.id, { description: e.target.value })}
                    onBlur={flushSave}
                    placeholder="补充这步操作的上下文…"
                  />
                </div>
              </div>

              {activeStep.detail &&
                ((activeStep.detail.selection?.length ?? 0) > 0 ||
                  !!activeStep.detail.selectedText?.trim() ||
                  !!activeStep.detail.zoom ||
                  !!activeStep.detail.drag) && (
                  <div className="step-detail-info">
                    <div className="step-detail-info-head">识别详情</div>
                    {!!activeStep.detail.selectedText?.trim() && (
                      <div className="detail-block">
                        <label>选中文字</label>
                        <p className="selected-text">{activeStep.detail.selectedText}</p>
                      </div>
                    )}
                    {(activeStep.detail.selection?.length ?? 0) > 0 && (
                      <div className="detail-block">
                        <label>选择项</label>
                        <ul className="selection-list">
                          {(activeStep.detail.selection ?? []).map((it, i) => (
                            <li key={`${it.name}-${i}`}>
                              <span className="sel-name">{it.name || "未命名项"}</span>
                              {it.role && <span className="sel-role">{it.role}</span>}
                              <span className={`sel-state ${it.state}`}>
                                {STATE_LABEL[it.state] ?? it.state}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {activeStep.detail.zoom && (
                      <div className="detail-block">
                        <label>缩放</label>
                        <p>
                          {ZOOM_DIRECTION[activeStep.detail.zoom.direction] ??
                            activeStep.detail.zoom.direction}
                          {activeStep.detail.zoom.method
                            ? ` · ${ZOOM_METHOD[activeStep.detail.zoom.method] ?? activeStep.detail.zoom.method}`
                            : ""}
                        </p>
                      </div>
                    )}
                    {activeStep.detail.drag && (
                      <div className="detail-block">
                        <label>拖动范围</label>
                        <p>
                          ({Math.round(activeStep.detail.drag.fromX)},{" "}
                          {Math.round(activeStep.detail.drag.fromY)}) → (
                          {Math.round(activeStep.detail.drag.toX)},{" "}
                          {Math.round(activeStep.detail.drag.toY)})
                        </p>
                      </div>
                    )}
                  </div>
                )}

              {activeStep.annotation && activeStep.shot && (() => {
                const ann = activeStep.annotation!;
                const r = ann.r;
                const frame = activeStep.shot!.frameBounds;
                const diameter = Math.min(0.4, Math.max(0.01, r.w));
                const resize = (value: number) => {
                  const w = Math.min(0.4, Math.max(0.01, value));
                  const h = frame.w > 0 ? (w * frame.w) / frame.h : w;
                  const cx = r.x + r.w / 2;
                  const cy = r.y + r.h / 2;
                  updateStep(activeStep.id, {
                    annotation: {
                      ...ann,
                      r: { x: cx - w / 2, y: cy - h / 2, w, h },
                    },
                  });
                };
                return (
                  <div className="annotation-control">
                    <label htmlFor="annotation-size">自动圈选大小</label>
                    <input
                      id="annotation-size"
                      type="range"
                      min={0.01}
                      max={0.4}
                      step={0.005}
                      value={diameter}
                      onChange={(e) => resize(Number(e.target.value))}
                      onPointerUp={flushSave}
                      onKeyUp={flushSave}
                    />
                    <span className="annotation-value">{(diameter * 100).toFixed(1)}%</span>
                    <span className="annotation-note">按截图宽度百分比；调整自动保存</span>
                  </div>
                );
              })()}

              {(activeStep.textAnnotations?.length ?? 0) > 0 && (
                <div className="text-annotations">
                  <div className="text-annotations-head">
                    <label>文字标注</label>
                    <span>选择「选择」工具后可在画布上拖动文字</span>
                  </div>
                  {(activeStep.textAnnotations ?? []).map((t) => (
                    <div className="text-annotation-row" key={t.id}>
                      <span className="text-annotation-icon">
                        <Icon name="text" size={13} />
                      </span>
                      <input
                        type="text"
                        value={t.text}
                        onChange={(e) => changeText(t.id, e.target.value)}
                        onBlur={flushSave}
                        aria-label="文字标注内容"
                      />
                      <button
                        type="button"
                        className="icon-btn subtle"
                        title="删除文字标注"
                        aria-label="删除文字标注"
                        onClick={() => removeText(t.id)}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="detail-meta">
                {activeStep.target?.path && (
                  <span className="path-chip" title={activeStep.target.path}>
                    <Icon name="app" size={13} />
                    {activeStep.target.path}
                  </span>
                )}
                <span className="spacer" />
                {(activeStep.manualAnnotations.length > 0 ||
                  activeStep.redactions.length > 0) && (
                  <button className="btn small ghost danger with-icon" onClick={clearMarks}>
                    <Icon name="trash" size={13} />
                    清除标注与遮罩
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="detail-scroll detail-empty">
              选择左侧的一个步骤，查看并编辑它的标题、说明与标注。
            </div>
          )}
        </aside>
      </div>

      {aiDialog && (
        <div
          className={`modal-back ${aiModal.closing ? "closing" : ""}`}
          onClick={aiModal.close}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="AI 优化文案"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <span className="modal-icon">
                <Icon name="sparkles" size={18} />
              </span>
              <div>
                <h3>AI 优化文案</h3>
                <p>选择优化方式后开始处理。</p>
              </div>
            </div>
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
              <button className="btn ghost" onClick={aiModal.close}>
                取消
              </button>
              <button className="btn primary" onClick={() => runAi(aiMode)}>
                开始优化
              </button>
            </div>
          </div>
        </div>
      )}

      {textDialog && (
        <div
          className={`modal-back ${textModal.closing ? "closing" : ""}`}
          onClick={textModal.close}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="添加文字标注"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <span className="modal-icon">
                <Icon name="text" size={18} />
              </span>
              <div>
                <h3>添加文字标注</h3>
                <p>输入要显示在截图上的文字，添加后可拖动调整位置。</p>
              </div>
            </div>
            <input
              className="text-dialog-input"
              type="text"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirmText();
                }
              }}
              autoFocus
              placeholder="例如：注意这里"
              aria-label="文字标注内容"
            />
            <div className="modal-foot">
              <button className="btn ghost" onClick={textModal.close}>
                取消
              </button>
              <button className="btn primary" onClick={confirmText}>
                添加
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
          <span className="export-notice-title">
            <Icon name="check" size={15} /> 导出完成，点击定位
          </span>
          <small>{exportNotice.dir}</small>
        </div>
      )}
    </div>
  );
}