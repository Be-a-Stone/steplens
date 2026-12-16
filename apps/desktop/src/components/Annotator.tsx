import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { api } from "../api";
import Icon from "./Icon";

type Tool = "pen" | "rect" | "ellipse";
type Point = { x: number; y: number };
type Shape =
  | { tool: "pen"; color: string; points: Point[] }
  | { tool: "rect" | "ellipse"; color: string; x: number; y: number; w: number; h: number };

const COLORS = ["#ff3b30", "#ffcc00", "#34c759", "#0a84ff", "#ffffff"];

function paintShape(g: CanvasRenderingContext2D, shape: Shape, lineWidth: number) {
  g.save();
  g.strokeStyle = shape.color;
  g.fillStyle = shape.color;
  g.lineWidth = lineWidth;
  g.lineCap = "round";
  g.lineJoin = "round";
  if (shape.tool === "pen") {
    const pts = shape.points;
    if (pts.length === 1) {
      g.beginPath();
      g.arc(pts[0].x, pts[0].y, lineWidth / 2, 0, Math.PI * 2);
      g.fill();
    } else if (pts.length > 1) {
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i].x, pts[i].y);
      g.stroke();
    }
  } else {
    const x = Math.min(shape.x, shape.x + shape.w);
    const y = Math.min(shape.y, shape.y + shape.h);
    const w = Math.abs(shape.w);
    const h = Math.abs(shape.h);
    g.beginPath();
    if (shape.tool === "rect") {
      g.strokeRect(x, y, w, h);
    } else {
      g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.restore();
}

/// 录制中屏幕标注窗口：以当前屏幕截图为底图，支持自由画笔 / 矩形 / 椭圆标注。
export default function Annotator() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const shapesRef = useRef<Shape[]>([]);
  const currentRef = useRef<Shape | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState(0);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const lineWidth = Math.max(4, Math.round(canvas.width / 420));
    for (const s of shapesRef.current) paintShape(g, s, lineWidth);
    if (currentRef.current) paintShape(g, currentRef.current, lineWidth);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .getAnnotationContext()
      .then((ctx) => {
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          const canvas = canvasRef.current;
          if (!canvas) return;
          canvas.width = ctx.width;
          canvas.height = ctx.height;
          imgRef.current = img;
          redraw();
          setReady(true);
        };
        img.onerror = () => {
          if (!cancelled) setError("加载当前屏幕截图失败");
        };
        img.src = ctx.imageDataUrl;
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [redraw]);

  const cancel = useCallback(async () => {
    if (busy) return;
    try {
      await api.cancelAnnotation();
    } catch (e) {
      setError(String(e));
    }
  }, [busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancel]);

  const pointOf = (e: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const canvas = e.currentTarget;
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * canvas.width) / Math.max(1, r.width),
      y: ((e.clientY - r.top) * canvas.height) / Math.max(1, r.height),
    };
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!ready || busy || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pointOf(e);
    currentRef.current =
      tool === "pen"
        ? { tool: "pen", color, points: [p] }
        : { tool, color, x: p.x, y: p.y, w: 0, h: 0 };
    redraw();
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cur = currentRef.current;
    if (!cur) return;
    const p = pointOf(e);
    if (cur.tool === "pen") cur.points.push(p);
    else {
      cur.w = p.x - cur.x;
      cur.h = p.y - cur.y;
    }
    redraw();
  };

  const finishStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cur = currentRef.current;
    if (!cur) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* 忽略释放捕获失败 */
    }
    currentRef.current = null;
    const valid =
      cur.tool === "pen"
        ? cur.points.length > 1
        : Math.abs(cur.w) > 3 && Math.abs(cur.h) > 3;
    if (valid) {
      shapesRef.current.push(cur);
      setCount(shapesRef.current.length);
    }
    redraw();
  };

  const undo = () => {
    if (busy) return;
    shapesRef.current.pop();
    setCount(shapesRef.current.length);
    redraw();
  };

  const clearAll = () => {
    if (busy) return;
    shapesRef.current = [];
    currentRef.current = null;
    setCount(0);
    redraw();
  };

  const save = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.saveAnnotation(canvas.toDataURL("image/png"));
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };

  return (
    <div className="annotator">
      <canvas
        ref={canvasRef}
        className="annotator-canvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />
      <div className="annotator-toolbar">
        <div className="annotator-tools">
          <button className={`annotator-tool ${tool === "pen" ? "on" : ""}`} onClick={() => setTool("pen")}>
            画笔
          </button>
          <button className={`annotator-tool ${tool === "rect" ? "on" : ""}`} onClick={() => setTool("rect")}>
            矩形
          </button>
          <button className={`annotator-tool ${tool === "ellipse" ? "on" : ""}`} onClick={() => setTool("ellipse")}>
            圆形
          </button>
        </div>
        <div className="annotator-colors">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`annotator-color ${color === c ? "on" : ""}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
              aria-label={`颜色 ${c}`}
            />
          ))}
        </div>
        <div className="annotator-actions">
          <button className="btn small ghost annotator-btn" onClick={undo} disabled={busy || count === 0}>
            撤销
          </button>
          <button className="btn small ghost annotator-btn" onClick={clearAll} disabled={busy || count === 0}>
            清空
          </button>
          <button className="btn small ghost annotator-btn" onClick={cancel} disabled={busy}>
            取消
          </button>
          <button className="btn small primary with-icon annotator-btn" onClick={save} disabled={busy || !ready}>
            <Icon name="check" size={14} />
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
      {!ready && !error && <div className="annotator-loading">正在准备当前屏幕画面…</div>}
      {error && <div className="annotator-error">{error}</div>}
      <div className="annotator-hint">在当前屏幕上拖动鼠标进行标注 · Esc 取消</div>
    </div>
  );
}
