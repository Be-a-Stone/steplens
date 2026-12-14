import { useCallback, useRef, useState } from "react";
import type { Rect, Step } from "../api";

export type Tool = "select" | "annotate" | "redact" | "text";

type Props = {
  step: Step;
  src: string | null;
  tool: Tool;
  onSubmit: (rect: Rect, ellipse: boolean) => void;
  onPlaceText: (x: number, y: number) => void;
  onMoveText: (id: string, x: number, y: number) => void;
};

type Draft = { x: number; y: number; w: number; h: number };

function pct(r: Rect, key: "x" | "y" | "w" | "h") {
  return `${r[key] * 100}%`;
}

export default function ShotCanvas({
  step,
  src,
  tool,
  onSubmit,
  onPlaceText,
  onMoveText,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const startPt = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const frac = (clientX: number, clientY: number) => {
    const el = wrapRef.current!;
    const b = el.getBoundingClientRect();
    return {
      x: Math.min(Math.max((clientX - b.left) / b.width, 0), 1),
      y: Math.min(Math.max((clientY - b.top) / b.height, 0), 1),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    if (!src) return;
    if (tool === "text") {
      const p = frac(e.clientX, e.clientY);
      onPlaceText(p.x, p.y);
      return;
    }
    if (tool === "select") return;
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
    return <div className="no-shot">该步骤没有截图（示例文档以外暂不可用）</div>;
  }

  const clampUnit = (v: number) => Math.min(0.98, Math.max(0, v));

  return (
    <div
      ref={wrapRef}
      className={`shot-wrap ${tool !== "select" ? "drawing" : ""}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <img src={src} alt="" draggable={false} />

      <div className="shot-layer">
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

        {(step.textAnnotations ?? []).map((t) => (
          <div
            key={t.id}
            className={`ov-text ${tool === "select" ? "draggable" : ""}`}
            style={{
              left: `${t.x * 100}%`,
              top: `${t.y * 100}%`,
              fontSize: `${(t.size || 0.03) * 100}cqw`,
              pointerEvents: tool === "select" ? "auto" : "none",
            }}
            onPointerDown={(e) => {
              if (tool !== "select") return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = {
                id: t.id,
                startX: e.clientX,
                startY: e.clientY,
                origX: t.x,
                origY: t.y,
              };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.id !== t.id) return;
              const b = wrapRef.current!.getBoundingClientRect();
              const dx = (e.clientX - d.startX) / b.width;
              const dy = (e.clientY - d.startY) / b.height;
              onMoveText(t.id, clampUnit(d.origX + dx), clampUnit(d.origY + dy));
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
          >
            {t.text}
          </div>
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
    </div>
  );
}
