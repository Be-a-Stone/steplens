import { useCallback, useRef, useState } from "react";
import type { Rect, Step } from "../api";

type Tool = "select" | "annotate" | "redact";

type Props = {
  step: Step;
  src: string | null;
  tool: Tool;
  onSubmit: (rect: Rect, ellipse: boolean) => void;
};

type Draft = { x: number; y: number; w: number; h: number };

function pct(r: Rect, key: "x" | "y" | "w" | "h") {
  return `${r[key] * 100}%`;
}

export default function ShotCanvas({ step, src, tool, onSubmit }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const startPt = useRef<{ x: number; y: number } | null>(null);

  const frac = (clientX: number, clientY: number) => {
    const el = wrapRef.current!;
    const b = el.getBoundingClientRect();
    return {
      x: Math.min(Math.max((clientX - b.left) / b.width, 0), 1),
      y: Math.min(Math.max((clientY - b.top) / b.height, 0), 1),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    if (tool === "select" || !src) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = frac(e.clientX, e.clientY);
    startPt.current = p;
    setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!startPt.current) return;
    const p = frac(e.clientX, e.clientY);
    const s = startPt.current;
    setDraft({
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x),
      h: Math.abs(p.y - s.y),
    });
  };

  const onUp = useCallback(() => {
    const d = draft;
    startPt.current = null;
    setDraft(null);
    if (!d || d.w < 0.01 || d.h < 0.01) return;
    onSubmit(d, false);
  }, [draft, onSubmit]);

  if (!src) {
    return <div className="no-shot">该步骤没有截图（例如快捷键操作未截帧）</div>;
  }

  return (
    <div
      ref={wrapRef}
      className={`shot-wrap ${tool !== "select" ? "drawing" : ""}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      <img src={src} alt="" draggable={false} />

      {step.annotation && (
        <div
          className="ov auto"
          style={{
            left: pct(step.annotation.r, "x"),
            top: pct(step.annotation.r, "y"),
            width: pct(step.annotation.r, "w"),
            height: pct(step.annotation.r, "h"),
            borderRadius: step.annotation.kind === "ellipse" ? "50%" : "8px",
          }}
        />
      )}

      {step.manualAnnotations.map((a) => (
        <div
          key={a.id}
          className="ov manual"
          style={{
            left: pct(a.r, "x"),
            top: pct(a.r, "y"),
            width: pct(a.r, "w"),
            height: pct(a.r, "h"),
            borderRadius: a.kind === "ellipse" ? "50%" : "6px",
          }}
        />
      ))}

      {step.redactions.map((r) => (
        <div
          key={r.id}
          className="ov redact"
          style={{
            left: pct(r.r, "x"),
            top: pct(r.r, "y"),
            width: pct(r.r, "w"),
            height: pct(r.r, "h"),
          }}
        />
      ))}

      {draft && (
        <div
          className="ov-draw"
          style={{
            left: pct(draft, "x"),
            top: pct(draft, "y"),
            width: pct(draft, "w"),
            height: pct(draft, "h"),
          }}
        />
      )}
    </div>
  );
}