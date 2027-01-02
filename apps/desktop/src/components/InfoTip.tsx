import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/// 信息提示图标统一悬浮延迟（毫秒）：鼠标停留超过该时长才弹出说明。
export const INFO_TIP_DELAY_MS = 600;

type Props = {
  /// 提示内容（可包含多段文案，原说明文字完整保留）。
  content: ReactNode;
  /// 无障碍标签。
  label?: string;
  className?: string;
};

type Position = {
  left: number;
  top: number;
  width: number;
  placement: "top" | "bottom";
};

/// 圆形 `?` 信息提示图标：默认只显示图标，悬浮超过 INFO_TIP_DELAY_MS 后
/// 在图标附近弹出固定定位的提示层（脱离文档流，不引起布局跳动）。
export default function InfoTip({ content, label = "查看说明", className }: Props) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Position>({ left: 0, top: 0, width: 300, placement: "bottom" });

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const computePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(340, Math.max(220, vw - 24));
    const center = r.left + r.width / 2;
    const left = Math.min(Math.max(12, center - width / 2), Math.max(12, vw - width - 12));
    // 下方空间不足且上方更宽裕时向上弹出。
    const placement: "top" | "bottom" =
      r.bottom + 200 > vh && r.top > 220 ? "top" : "bottom";
    const top = placement === "top" ? Math.max(8, r.top - 8) : Math.min(vh - 8, r.bottom + 8);
    setPos({ left, top, width, placement });
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  const scheduleShow = useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      computePosition();
      setOpen(true);
    }, INFO_TIP_DELAY_MS);
  }, [clearTimer, computePosition]);

  const showNow = useCallback(() => {
    clearTimer();
    computePosition();
    setOpen(true);
  }, [clearTimer, computePosition]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useEffect(() => {
    if (!open) return;
    const onViewportChange = () => hide();
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open, hide]);

  return (
    <span className={`info-tip ${className ?? ""}`}>
      <button
        ref={btnRef}
        type="button"
        className="info-tip-btn"
        aria-label={label}
        aria-expanded={open}
        onMouseEnter={scheduleShow}
        onMouseLeave={hide}
        onFocus={scheduleShow}
        onBlur={hide}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (open) hide();
          else showNow();
        }}
      >
        ?
      </button>
      {open &&
        createPortal(
          <div
            className={`info-tip-popover ${pos.placement}`}
            role="tooltip"
            style={{
              left: pos.left,
              top: pos.top,
              width: pos.width,
              ...(pos.placement === "top" ? { transform: "translateY(-100%)" } : null),
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  );
}
