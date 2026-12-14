import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 弹窗关闭动画：先标记 closing（CSS 播放退场），延迟后再真正卸载。
 * 返回 `closing` 供根节点加类名。
 */
export function useModalClose(
  onClose: () => void,
  delay = 160,
  canClose?: () => boolean,
) {
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);

  const close = useCallback(() => {
    if (timer.current !== null) return;
    setClosing(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      onClose();
    }, delay);
  }, [onClose, delay]);

  // Esc 关闭（可按 canClose 阻止，例如导出进行中）。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (!canClose || canClose())) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, canClose]);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  return { closing, close };
}
