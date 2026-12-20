import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type Document,
  type ExportFormat,
  type Rect,
  type Step,
  type TextAnnotation,
} from "../api";
import ShotCanvas, { type Tool } from "./ShotCanvas";
import Icon from "./Icon";
import {
  SHARE_TARGET_LABEL,
  buildShareText,
  shareDocument,
  type ShareTarget,
} from "../share";
import {
  canRecord,
  formatElapsed,
  getRecorderState,
  moveAppToBack,
  readRecordedShot,
  startRecording as startNativeRecording,
  stopRecording as stopNativeRecording,
  type RecorderState,
} from "../recorder";

type Props = {
  id: string;
  toast: (t: string) => void;
  onBack: () => void;
};

const kindLabel: Record<string, string> = {
  click: "点击",
  double_click: "双击",
  right_click: "右键",
  long_click: "长按",
  key_press: "快捷键",
  scroll: "滚动",
};

const formats: { id: ExportFormat; title: string; desc: string }[] = [
  { id: "html", title: "HTML 分享页", desc: "单文件网页" },
  { id: "markdown", title: "Markdown", desc: "便于二次编辑" },
  { id: "both", title: "两者都要", desc: "HTML + Markdown" },
  { id: "docx", title: "Word（.docx）", desc: "Word / WPS 可编辑" },
  { id: "pdf", title: "PDF（.pdf）", desc: "版式固定，适合打印" },
];

export default function EditorScreen({ id, toast, onBack }: Props) {
  const [doc, setDoc] = useState<Document | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [shots, setShots] = useState<Record<string, string>>({});
  const [textDialog, setTextDialog] = useState<{ x: number; y: number } | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("html");
  const [exportBusy, setExportBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharing, setSharing] = useState<ShareTarget | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recorder, setRecorder] = useState<RecorderState | null>(null);
  const saveTimer = useRef<number | null>(null);
  const docRef = useRef<Document | null>(null);
  const finishingRec = useRef(false);

  docRef.current = doc;

  // 返回页面时恢复仍在进行的录制状态（例如从目标应用切回 StepLens）
  useEffect(() => {
    if (!canRecord()) return;
    let cancelled = false;
    getRecorderState().then((st) => {
      if (!cancelled && st?.active) {
        setRecording(true);
        setRecorder(st);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .loadProject(id)
      .then((d) => {
        if (cancelled) return;
        setDoc(d);
        setActive((cur) => cur ?? d.steps[0]?.id ?? null);
      })
      .catch((e) => toast(`打开失败：${e}`));
    return () => {
      cancelled = true;
    };
  }, [id, toast]);

  // 按需加载截图（本地示例统一返回占位图）。
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    (async () => {
      const missing = doc.steps.filter((s) => s.shot && !shots[s.shot.file]).map((s) => s.shot!);
      if (missing.length === 0) return;
      const entries: Record<string, string> = {};
      for (const shot of missing) {
        try {
          let url: string | null = null;
          if (shot.file.startsWith("rec-")) url = await readRecordedShot(shot.file);
          if (!url) url = await api.readShot(id, shot.file);
          if (url) entries[shot.file] = url;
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

  const scheduleSave = useCallback((next: Document) => {
    setDoc(next);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      api.saveProject(next).catch(() => {});
    }, 400);
  }, []);

  const flushSave = useCallback(() => {
    if (!saveTimer.current) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const d = docRef.current;
    if (d) api.saveProject(d).catch(() => {});
  }, []);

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

  const editActive = (updater: (step: Step) => Partial<Step>) => {
    if (!doc || !active) return;
    const step = doc.steps.find((s) => s.id === active);
    if (!step) return;
    updateStep(step.id, updater(step));
  };

  const editTexts = (updater: (list: TextAnnotation[]) => TextAnnotation[]) => {
    editActive((step) => ({ textAnnotations: updater(step.textAnnotations ?? []) }));
  };

  const onDraw = (rect: Rect) => {
    if (!doc || !active) return;
    if (tool === "redact") {
      editActive((s) => ({
        redactions: [...s.redactions, { id: `r-${Date.now()}`, r: rect, kind: "blur" }],
      }));
    } else {
      editActive((s) => ({
        manualAnnotations: [
          ...s.manualAnnotations,
          { id: `a-${Date.now()}`, kind: "rect", r: rect, confidence: 1 },
        ],
      }));
    }
  };

  const clearMarks = () => {
    editActive(() => ({ manualAnnotations: [], redactions: [] }));
    toast("已清除手动标注与遮罩");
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

  const confirmText = () => {
    const text = textDraft.trim();
    if (!text) {
      toast("请输入文字内容");
      return;
    }
    const pos = textDialog ?? { x: 0.5, y: 0.5 };
    editTexts((list) => [
      ...list,
      { id: `t-${Date.now()}`, text, x: pos.x, y: pos.y, size: 0.035 },
    ]);
    setTextDialog(null);
    setTextDraft("");
    setTool("select");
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
    const idx = doc.steps.findIndex((s) => s.id === stepId);
    const steps = doc.steps.filter((s) => s.id !== stepId);
    scheduleSave({ ...doc, steps });
    const next = steps[Math.min(idx, steps.length - 1)];
    setActive(next?.id ?? null);
    setConfirmDelete(false);
    toast("已删除该步骤");
  };

  const runExport = async () => {
    if (!doc) return;
    setExportBusy(true);
    try {
      const settings = await api.getSettings();
      const res = await api.exportProject(doc.id, settings.exportDir, exportFormat);
      const label = formats.find((f) => f.id === exportFormat)?.title ?? exportFormat;
      toast(`已导出 ${label} · 演示路径：${res.dir}`);
      setExportOpen(false);
    } catch (e) {
      toast(`导出失败：${e}`);
    } finally {
      setExportBusy(false);
    }
  };

  const handleShare = async (target: ShareTarget) => {
    if (!doc || sharing) return;
    setSharing(target);
    try {
      const res = await shareDocument(doc, target);
      const label = SHARE_TARGET_LABEL[target];
      if (res.status === "shared") {
        toast("分享完成");
        setShareOpen(false);
      } else if (res.status === "started" || res.status === "copied") {
        toast(
          res.message ||
            (res.status === "copied" ? "已复制文档内容" : `已调起${label}，请在应用内完成发送`),
        );
        setShareOpen(false);
      } else if (res.status === "cancelled") {
        toast("已取消分享");
      } else if (res.status === "not_installed") {
        toast(res.message || `未检测到${label}，请先安装，或改用系统分享`);
      } else if (res.status === "unsupported") {
        toast(res.message || "当前环境不支持系统分享");
      } else {
        toast(`分享失败：${res.message || "请稍后重试"}`);
      }
    } finally {
      setSharing(null);
    }
  };

  const finishRecording = useCallback(async () => {
    if (finishingRec.current) return;
    finishingRec.current = true;
    try {
      const steps = await stopNativeRecording();
      if (steps.length > 0) {
        const shotEntries: Record<string, string> = {};
        for (const s of steps) {
          if (!s.shot) continue;
          const url = await readRecordedShot(s.shot.file);
          if (url) shotEntries[s.shot.file] = url;
        }
        if (Object.keys(shotEntries).length > 0) {
          setShots((prev) => ({ ...prev, ...shotEntries }));
        }
        setDoc((prev) => {
          if (!prev) return prev;
          const next: Document = {
            ...prev,
            updatedAt: new Date().toISOString(),
            steps: [...prev.steps, ...steps],
          };
          const appName = steps.find((s) => s.target?.description)?.target?.description;
          if (!next.capture.appName && appName) {
            next.capture = { ...next.capture, appName };
          }
          api.saveProject(next).catch(() => {});
          return next;
        });
        setActive(steps[0].id);
        setConfirmDelete(false);
        toast(`录制完成，新增 ${steps.length} 个步骤`);
      } else {
        toast("录制已结束，本次未捕获到可点击控件步骤");
      }
    } catch (e) {
      toast(`结束录制失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      finishingRec.current = false;
      setRecording(false);
      setRecorder(null);
    }
  }, [toast]);

  const toggleRecording = async () => {
    if (recording) {
      await finishRecording();
      return;
    }
    if (!canRecord()) {
      toast("当前为浏览器预览环境，屏幕录制需在 Android App 中使用");
      return;
    }
    const res = await startNativeRecording();
    if (res.status === "started") {
      setRecording(true);
      setRecorder({ active: true, ended: false, elapsedMs: 0, steps: 0 });
      let autoMoveToBack = true;
      try {
        const settings = await api.getSettings();
        autoMoveToBack = settings.background?.autoMoveToBack !== false;
      } catch {
        /* 读取设置失败时使用默认值（自动退到后台） */
      }
      toast(
        autoMoveToBack
          ? "录制已开始，将自动退到后台，请切换到目标应用操作；返回 StepLens 点击「结束录制」"
          : "录制已开始，请手动切换到目标应用操作；返回 StepLens 点击「结束录制」",
      );
      if (autoMoveToBack) {
        window.setTimeout(() => {
          void moveAppToBack();
        }, 1000);
      }
    } else if (res.status === "cancelled") {
      toast("已取消屏幕录制授权");
    } else {
      toast(res.message || "无法开始录制");
    }
  };

  useEffect(() => {
    if (!recording) return;
    let cancelled = false;
    let timer: number | null = null;
    const poll = async () => {
      const st = await getRecorderState();
      if (cancelled) return;
      if (st) {
        setRecorder(st);
        if (!st.active) {
          void finishRecording();
          return;
        }
      }
      timer = window.setTimeout(poll, 600);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [recording, finishRecording]);

  if (!doc) {
    return (
      <div className="screen editor-screen">
        <header className="appbar">
          <button className="icon-btn" aria-label="返回" onClick={onBack}>
            <Icon name="arrowLeft" size={18} />
          </button>
          <div className="appbar-title">正在打开…</div>
        </header>
        <div className="loading-box">正在打开文档…</div>
      </div>
    );
  }

  const activeStep = doc.steps.find((s) => s.id === active) ?? null;
  const activeIdx = activeStep ? doc.steps.findIndex((s) => s.id === activeStep.id) + 1 : 0;
  const visibleCount = doc.steps.filter((s) => !s.hidden).length;

  return (
    <div className="screen editor-screen">
      <header className="appbar">
        <button
          className="icon-btn"
          aria-label="返回"
          onClick={() => {
            flushSave();
            onBack();
          }}
        >
          <Icon name="arrowLeft" size={18} />
        </button>
        <div className="appbar-title">
          <b>{doc.title || "未命名文档"}</b>
          <small>
            {visibleCount} 步{activeStep ? ` · 第 ${activeIdx} 步` : ""}
          </small>
        </div>
        <button
          className="icon-btn share-entry"
          aria-label="快速发送"
          title="快速发送"
          onClick={() => setShareOpen(true)}
          disabled={sharing !== null}
        >
          <Icon name="share" size={18} />
        </button>
        <button className="btn small primary with-icon" onClick={() => setExportOpen(true)}>
          <Icon name="export" size={15} />
          导出
        </button>
      </header>

      <div className="editor-scroll">
        {doc.steps.length === 0 ? (
          <div className="home-empty">
            <Icon name="doc" size={26} />
            <p>
              {recording
                ? "正在录制中… 请切换到目标应用操作，返回 StepLens 后点击「结束录制」。"
                : "这个文档还没有步骤。点击下方「开始录制」采集 Android 屏幕上的点击操作，或打开桌面端录制后的文档。"}
            </p>
            <button
              className={`btn with-icon ${recording ? "recording" : "primary"}`}
              onClick={toggleRecording}
            >
              <Icon name={recording ? "stop" : "play"} size={15} />
              {recording ? "结束录制" : "开始录制"}
            </button>
            {recording && recorder && (
              <small className="empty-rec-hint">
                已录制 {formatElapsed(recorder.elapsedMs)} · {recorder.steps} 个步骤
              </small>
            )}
          </div>
        ) : (
          <>
            <div className="step-strip" role="tablist" aria-label="步骤">
              {doc.steps.map((s, i) => (
                <button
                  key={s.id}
                  role="tab"
                  aria-selected={active === s.id}
                  className={`step-chip ${active === s.id ? "on" : ""} ${
                    s.hidden ? "hidden-step" : ""
                  }`}
                  onClick={() => {
                    setActive(s.id);
                    setConfirmDelete(false);
                  }}
                >
                  <span className="step-chip-thumb">
                    {s.shot && shots[s.shot.file] ? (
                      <img src={shots[s.shot.file]} alt="" draggable={false} />
                    ) : (
                      <Icon name="image" size={16} />
                    )}
                  </span>
                  <span className="step-chip-body">
                    <b>{i + 1}</b>
                    <span>{s.title || kindLabel[s.kind] || "步骤"}</span>
                  </span>
                </button>
              ))}
            </div>

            {activeStep && (
              <>
                <div className="canvas-area">
                  <ShotCanvas
                    step={activeStep}
                    src={activeStep.shot ? shots[activeStep.shot.file] ?? null : null}
                    tool={tool}
                    onSubmit={onDraw}
                    onPlaceText={(x, y) => {
                      setTextDraft("");
                      setTextDialog({ x, y });
                    }}
                    onMoveText={moveText}
                  />
                </div>

                <div className="tool-row">
                  {(
                    [
                      { id: "select", label: "选择", icon: "cursor" },
                      { id: "annotate", label: "框选", icon: "crop" },
                      { id: "redact", label: "打码", icon: "blur" },
                      { id: "text", label: "文字", icon: "text" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      className={`tool-btn ${tool === t.id ? "on" : ""}`}
                      onClick={() => setTool(t.id)}
                      disabled={t.id !== "select" && !activeStep.shot}
                    >
                      <Icon name={t.icon} size={17} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>

                <div className="panel">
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
                        annotation: { ...ann, r: { x: cx - w / 2, y: cy - h / 2, w, h } },
                      });
                    };
                    return (
                      <div className="annotation-control">
                        <div className="annotation-head">
                          <label htmlFor="ann-size">自动圈选大小</label>
                          <span className="annotation-value">{(diameter * 100).toFixed(1)}%</span>
                        </div>
                        <input
                          id="ann-size"
                          type="range"
                          min={0.01}
                          max={0.4}
                          step={0.005}
                          value={diameter}
                          onChange={(e) => resize(Number(e.target.value))}
                          onPointerUp={flushSave}
                        />
                      </div>
                    );
                  })()}

                  {(activeStep.textAnnotations?.length ?? 0) > 0 && (
                    <div className="text-annotations">
                      <div className="text-annotations-head">
                        <label>文字标注</label>
                        <span>选择「选择」工具后可拖动文字</span>
                      </div>
                      {(activeStep.textAnnotations ?? []).map((t) => (
                        <div className="text-annotation-row" key={t.id}>
                          <Icon name="text" size={13} />
                          <input
                            type="text"
                            value={t.text}
                            aria-label="文字标注内容"
                            onChange={(e) => changeText(t.id, e.target.value)}
                            onBlur={flushSave}
                          />
                          <button
                            className="icon-btn subtle"
                            aria-label="删除文字标注"
                            onClick={() => removeText(t.id)}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="step-actions">
                    <button
                      className="btn small ghost with-icon"
                      onClick={() => reorder(activeStep.id, -1)}
                    >
                      <Icon name="chevronUp" size={14} />
                      上移
                    </button>
                    <button
                      className="btn small ghost with-icon"
                      onClick={() => reorder(activeStep.id, 1)}
                    >
                      <Icon name="chevronDown" size={14} />
                      下移
                    </button>
                    <button
                      className="btn small ghost with-icon"
                      onClick={() => updateStep(activeStep.id, { hidden: !activeStep.hidden })}
                    >
                      <Icon name="eyeOff" size={14} />
                      {activeStep.hidden ? "取消隐藏" : "隐藏"}
                    </button>
                    <button
                      className="btn small ghost danger with-icon"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Icon name="trash" size={14} />
                      删除
                    </button>
                  </div>

                  {confirmDelete && (
                    <div className="confirm-bar">
                      <span>确认删除这一步？删除后不可恢复。</span>
                      <div className="confirm-row">
                        <button
                          className="btn small danger"
                          onClick={() => removeStep(activeStep.id)}
                        >
                          删除
                        </button>
                        <button className="btn small ghost" onClick={() => setConfirmDelete(false)}>
                          取消
                        </button>
                      </div>
                    </div>
                  )}

                  {(activeStep.manualAnnotations.length > 0 ||
                    activeStep.redactions.length > 0) && (
                    <button className="btn small ghost with-icon" onClick={clearMarks}>
                      <Icon name="trash" size={13} />
                      清除标注与遮罩
                    </button>
                  )}
                </div>

                <div className="panel quick-actions">
                  <button
                    className={`btn with-icon ${recording ? "recording" : ""}`}
                    onClick={toggleRecording}
                    aria-label={
                      recording && recorder
                        ? `结束录制，已录制 ${formatElapsed(recorder.elapsedMs)}，${recorder.steps} 个步骤`
                        : "开始录制"
                    }
                  >
                    <Icon name={recording ? "stop" : "play"} size={15} />
                    {recording ? "结束录制" : "开始录制"}
                  </button>
                  <button
                    className="btn primary with-icon"
                    onClick={() => toast("移动端暂未接入 AI 文案（界面预览）")}
                  >
                    <Icon name="sparkles" size={15} />
                    AI 优化
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {shareOpen && (
        <div
          className="sheet-back"
          onClick={() => {
            if (!sharing) setShareOpen(false);
          }}
        >
          <div
            className="sheet share-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="快速发送"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-head">
              <span className="modal-icon">
                <Icon name="share" size={18} />
              </span>
              <div>
                <h3>快速发送</h3>
                <p>将当前文档内容以文本发送到已安装的聊天应用。</p>
              </div>
            </div>

            <div className="share-preview">
              <span className="share-preview-label">将发送</span>
              <b>{doc.title || "未命名文档"}</b>
              <small>
                {visibleCount} 步 · {buildShareText(doc).length} 字
              </small>
            </div>

            <div className="share-targets">
              <button
                className="share-target"
                onClick={() => handleShare("wechat")}
                disabled={sharing !== null}
              >
                <span className="share-target-icon wechat">微</span>
                <span className="share-target-main">
                  <b>{sharing === "wechat" ? "正在调起微信…" : "微信"}</b>
                  <small>发送给好友或群聊</small>
                </span>
                <Icon name="chevronRight" size={16} />
              </button>
              <button
                className="share-target"
                onClick={() => handleShare("qq")}
                disabled={sharing !== null}
              >
                <span className="share-target-icon qq">Q</span>
                <span className="share-target-main">
                  <b>{sharing === "qq" ? "正在调起 QQ…" : "QQ"}</b>
                  <small>发送给好友或群聊</small>
                </span>
                <Icon name="chevronRight" size={16} />
              </button>
              <button
                className="share-target"
                onClick={() => handleShare("system")}
                disabled={sharing !== null}
              >
                <span className="share-target-icon system">
                  <Icon name="share" size={16} />
                </span>
                <span className="share-target-main">
                  <b>{sharing === "system" ? "正在打开系统分享…" : "更多应用"}</b>
                  <small>打开系统分享面板选择聊天工具</small>
                </span>
                <Icon name="chevronRight" size={16} />
              </button>
            </div>

            <p className="share-hint">
              微信、QQ 会直接调起对应应用；若未安装会提示改用系统分享。发送内容为文档标题与全部可见步骤文字。
            </p>

            <div className="sheet-foot">
              <button
                className="btn ghost"
                onClick={() => setShareOpen(false)}
                disabled={sharing !== null}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {textDialog && (
        <div className="sheet-back" onClick={() => setTextDialog(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="添加文字标注" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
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
              autoFocus
              placeholder="例如：注意这里"
              aria-label="文字标注内容"
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirmText();
                }
              }}
            />
            <div className="sheet-foot">
              <button className="btn ghost" onClick={() => setTextDialog(null)}>
                取消
              </button>
              <button className="btn primary" onClick={confirmText}>
                添加
              </button>
            </div>
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="sheet-back" onClick={() => !exportBusy && setExportOpen(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="导出文档" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <span className="modal-icon">
                <Icon name="export" size={18} />
              </span>
              <div>
                <h3>导出文档</h3>
                <p>选择导出格式。移动端导出当前返回演示路径；需要立即发给同事可使用「快速发送」分享文档内容。</p>
              </div>
            </div>
            <div className="export-grid">
              {formats.map((f) => (
                <button
                  key={f.id}
                  className={`export-option ${exportFormat === f.id ? "on" : ""}`}
                  onClick={() => setExportFormat(f.id)}
                >
                  <b>{f.title}</b>
                  <small>{f.desc}</small>
                </button>
              ))}
            </div>
            <div className="sheet-foot">
              <button className="btn ghost" onClick={() => setExportOpen(false)} disabled={exportBusy}>
                取消
              </button>
              <button className="btn primary" onClick={runExport} disabled={exportBusy}>
                {exportBusy ? "导出中…" : "开始导出"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
