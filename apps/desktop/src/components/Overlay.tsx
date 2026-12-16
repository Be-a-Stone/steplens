import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { currentMonitor, getCurrentWindow, PhysicalPosition } from "@tauri-apps/api/window";
import { api, type OverlaySettings, type RecordingState } from "../api";
import Icon from "./Icon";

const DEFAULT_OVERLAY: OverlaySettings = {
  enabled: true,
  showElapsed: true,
  showSteps: true,
  autoSnap: true,
  snapDelaySecs: 5,
};

const HOLD_STOP_MS = 700;
const RING_R = 15;
const RING_C = 2 * Math.PI * RING_R;

const EMPTY_STATE: RecordingState = { active: false, paused: false, elapsedMs: 0, steps: 0 };

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function clampDelay(raw: number): number {
  if (!Number.isFinite(raw)) return 5;
  return Math.max(1, Math.min(600, Math.round(raw)));
}

/// 录制悬浮球：展示录制时长与步骤数；短按暂停/继续，长按结束录制；空闲自动贴边。
/// 窗口本身已排除出截图/录制，且点击不会生成录制步骤。
export default function Overlay() {
  const [overlay, setOverlay] = useState<OverlaySettings>(DEFAULT_OVERLAY);
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;

  const [state, setState] = useState<RecordingState>(EMPTY_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;
  const lastPollRef = useRef(Date.now());
  const [, setTick] = useState(0);

  const [stopping, setStopping] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);

  const winRef = useRef<ReturnType<typeof getCurrentWindow> | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef(0);
  const stopTriggeredRef = useRef(false);
  const lastUseRef = useRef(Date.now());
  const pressingRef = useRef(false);
  const snappingRef = useRef(false);
  const snapCancelRef = useRef(false);

  const getWin = useCallback(() => {
    if (winRef.current) return winRef.current;
    try {
      winRef.current = getCurrentWindow();
      return winRef.current;
    } catch {
      return null;
    }
  }, []);

  const touch = useCallback(() => {
    lastUseRef.current = Date.now();
    if (snappingRef.current) snapCancelRef.current = true;
  }, []);

  const applyState = useCallback((next: RecordingState) => {
    lastPollRef.current = Date.now();
    setState(next);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      applyState(await api.recordingState());
    } catch {
      /* 忽略读取失败 */
    }
  }, [applyState]);

  const loadSettings = useCallback(() => {
    api
      .getSettings()
      .then((s) => setOverlay(s.overlay ?? DEFAULT_OVERLAY))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadSettings();
    void refreshState();
    const unSettings = listen("sl://settings-updated", loadSettings);
    const unStatus = listen<{ type: string }>("sl://recording-status", (e) => {
      if (e.payload.type === "started") {
        setStopping(false);
        setHoldProgress(0);
        setState(EMPTY_STATE);
        lastPollRef.current = Date.now();
        lastUseRef.current = Date.now();
        snapCancelRef.current = false;
        void refreshState();
      } else if (e.payload.type === "ended") {
        setState(EMPTY_STATE);
      }
    });
    const unStep = listen("sl://step-added", () => {
      void refreshState();
    });
    const poll = window.setInterval(() => {
      void refreshState();
    }, 500);
    const tick = window.setInterval(() => {
      setTick((n) => (n + 1) % 1000);
    }, 250);
    return () => {
      unSettings.then((f) => f());
      unStatus.then((f) => f());
      unStep.then((f) => f());
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [loadSettings, refreshState]);

  // 指针状态跟踪：按下/悬停期间不自动贴边。
  useEffect(() => {
    const up = () => {
      pressingRef.current = false;
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
    };
  }, []);

  // 拖动（原生窗口拖动）结束后位置变化即视为使用，重新计时。
  useEffect(() => {
    const w = getWin();
    if (!w) return;
    let lastKey: string | null = null;
    const id = window.setInterval(() => {
      w.outerPosition()
        .then((p) => {
          const key = `${p.x},${p.y}`;
          if (lastKey !== null && key !== lastKey) lastUseRef.current = Date.now();
          lastKey = key;
        })
        .catch(() => {});
    }, 250);
    return () => window.clearInterval(id);
  }, [getWin, touch]);

  const snapToEdge = useCallback(async () => {
    const w = getWin();
    if (!w || snappingRef.current) return;
    snappingRef.current = true;
    snapCancelRef.current = false;
    try {
      const [pos, size, monitor] = await Promise.all([
        w.outerPosition(),
        w.outerSize(),
        currentMonitor(),
      ]);
      if (!monitor) return;
      const left = monitor.position.x;
      const top = monitor.position.y;
      const right = left + monitor.size.width;
      const bottom = top + monitor.size.height;
      const margin = Math.round(6 * (monitor.scaleFactor || 1));
      const cx = pos.x + size.width / 2;
      const cy = pos.y + size.height / 2;
      const dl = cx - left;
      const dr = right - cx;
      const dt = cy - top;
      const db = bottom - cy;
      let tx = pos.x;
      let ty = pos.y;
      const min = Math.min(dl, dr, dt, db);
      if (min === dl) tx = left + margin;
      else if (min === dr) tx = right - size.width - margin;
      else if (min === dt) ty = top + margin;
      else ty = bottom - size.height - margin;
      tx = Math.max(left, Math.min(right - size.width, tx));
      ty = Math.max(top, Math.min(bottom - size.height, ty));
      const sx = pos.x;
      const sy = pos.y;
      if (sx === tx && sy === ty) return;
      const steps = 12;
      for (let i = 1; i <= steps; i += 1) {
        if (snapCancelRef.current) return;
        const t = i / steps;
        const ease = 1 - Math.pow(1 - t, 3);
        await w.setPosition(
          new PhysicalPosition(Math.round(sx + (tx - sx) * ease), Math.round(sy + (ty - sy) * ease)),
        );
        await new Promise((r) => window.setTimeout(r, 16));
      }
    } catch {
      /* 忽略定位失败 */
    } finally {
      snappingRef.current = false;
    }
  }, [getWin]);

  // 空闲自动贴边检查。
  useEffect(() => {
    const id = window.setInterval(() => {
      const o = overlayRef.current;
      if (!o.autoSnap) return;
      if (!stateRef.current.active) return;
      if (pressingRef.current || snappingRef.current) return;
      const delay = clampDelay(o.snapDelaySecs) * 1000;
      if (Date.now() - lastUseRef.current < delay) return;
      void snapToEdge();
    }, 300);
    return () => window.clearInterval(id);
  }, [snapToEdge]);

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) cancelAnimationFrame(holdRafRef.current);
    };
  }, []);

  const togglePause = async () => {
    touch();
    try {
      const next = await api.setRecordingPaused(!stateRef.current.paused);
      applyState(next);
    } catch {
      /* 忽略切换失败 */
    }
  };

  const stop = async () => {
    setStopping(true);
    try {
      await api.stopRecording();
    } catch {
      setStopping(false);
      setHoldProgress(0);
    }
  };

  const startHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    touch();
    if (stopping) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略捕获失败 */
    }
    pressingRef.current = true;
    stopTriggeredRef.current = false;
    holdStartRef.current = performance.now();
    setHoldProgress(0);
    const loop = () => {
      const p = Math.min(1, (performance.now() - holdStartRef.current) / HOLD_STOP_MS);
      setHoldProgress(p);
      if (p >= 1) {
        holdRafRef.current = null;
        if (!stopTriggeredRef.current) {
          stopTriggeredRef.current = true;
          setHoldProgress(0);
          void stop();
        }
        return;
      }
      holdRafRef.current = requestAnimationFrame(loop);
    };
    holdRafRef.current = requestAnimationFrame(loop);
  };

  const cancelHold = () => {
    pressingRef.current = false;
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    if (!stopTriggeredRef.current) setHoldProgress(0);
  };

  const onBallPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    touch();
    const w = getWin();
    if (!w) return;
    lastUseRef.current = Date.now();
    w.startDragging().catch(() => {});
  };

  const elapsed = state.active
    ? state.elapsedMs + (state.paused ? 0 : Math.max(0, Date.now() - lastPollRef.current))
    : 0;
  const paused = state.active && state.paused;
  const showAnyMetric = overlay.showElapsed || overlay.showSteps;

  return (
    <div className="overlay-root">
      <div
        className={`ball ${paused ? "paused" : ""} ${stopping ? "stopping" : ""}`}
        onPointerDown={onBallPointerDown}
        onPointerMove={touch}
        onPointerEnter={touch}
        onPointerLeave={touch}
        title="拖动可移动悬浮球"
      >
        <div className="ball-head">
          <span className="ball-dot" />
          <span className="ball-state">{paused ? "已暂停" : "录制中"}</span>
        </div>
        {showAnyMetric ? (
          <>
            {overlay.showElapsed && <div className="ball-time">{formatElapsed(elapsed)}</div>}
            {overlay.showSteps && <div className="ball-steps">{state.steps} 步</div>}
          </>
        ) : (
          <div className="ball-empty">{paused ? "已暂停" : "录制中"}</div>
        )}
        <div className="ball-controls">
          <button
            type="button"
            className="ball-btn pause"
            onPointerDown={(e) => {
              e.stopPropagation();
              touch();
            }}
            onClick={(e) => {
              e.stopPropagation();
              void togglePause();
            }}
            aria-label={paused ? "继续录制" : "暂停录制"}
            title={paused ? "继续录制" : "暂停录制"}
          >
            <Icon name={paused ? "play" : "pause"} size={13} />
          </button>
          <button
            type="button"
            className={`ball-btn stop ${holdProgress > 0 ? "holding" : ""}`}
            onPointerDown={startHold}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onPointerLeave={cancelHold}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="长按结束录制"
            title="长按结束录制"
          >
            <svg className="hold-ring" viewBox="0 0 36 36" aria-hidden="true">
              <circle
                cx="18"
                cy="18"
                r={RING_R}
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - holdProgress)}
              />
            </svg>
            <Icon name={stopping ? "clock" : "stop"} size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}
