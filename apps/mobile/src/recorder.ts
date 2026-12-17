import { Capacitor, registerPlugin } from "@capacitor/core";
import type { Step, StepKind } from "./api";

export type RecorderState = {
  active: boolean;
  ended: boolean;
  elapsedMs: number;
  steps: number;
};

export type StartRecordingResult = {
  status: "started" | "cancelled" | "error";
  message?: string;
};

type NativeRecordedStep = {
  id: string;
  kind: string;
  title: string;
  description: string;
  label?: string;
  packageName?: string;
  appLabel?: string;
  timeMs: number;
  screenW: number;
  screenH: number;
  shotFile?: string;
  bounds?: [number, number, number, number];
};

type NativeRecorderPlugin = {
  start(): Promise<StartRecordingResult>;
  stop(): Promise<RecorderState>;
  state(): Promise<RecorderState>;
  consume(): Promise<{ steps: NativeRecordedStep[] }>;
  readShot(options: { file: string }): Promise<{ dataUrl?: string | null }>;
  moveToBack(): Promise<void>;
};

const RecorderBridge = registerPlugin<NativeRecorderPlugin>("RecorderBridge");

/** 仅 Android 原生壳支持真实录制；浏览器预览返回 false。 */
export function canRecord(): boolean {
  return Capacitor.isNativePlatform();
}

export async function startRecording(): Promise<StartRecordingResult> {
  if (!canRecord()) {
    return { status: "error", message: "当前为浏览器预览环境，屏幕录制需在 Android App 中使用" };
  }
  try {
    return await RecorderBridge.start();
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

export async function getRecorderState(): Promise<RecorderState | null> {
  if (!canRecord()) return null;
  try {
    return await RecorderBridge.state();
  } catch {
    return null;
  }
}

export async function stopRecording(): Promise<Step[]> {
  if (!canRecord()) return [];
  const state = await RecorderBridge.stop();
  if (!state) return [];
  const res = await RecorderBridge.consume();
  return (res?.steps ?? []).map(toStep);
}

export async function readRecordedShot(file: string): Promise<string | null> {
  if (!canRecord()) return null;
  try {
    const res = await RecorderBridge.readShot({ file });
    return res?.dataUrl ?? null;
  } catch {
    return null;
  }
}

export async function moveAppToBack(): Promise<void> {
  if (!canRecord()) return;
  try {
    await RecorderBridge.moveToBack();
  } catch {
    /* 忽略退后台失败 */
  }
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function toStep(raw: NativeRecordedStep): Step {
  const w = raw.screenW > 0 ? raw.screenW : 1;
  const h = raw.screenH > 0 ? raw.screenH : 1;
  const frameBounds = { x: 0, y: 0, w, h };
  const hasShot = Boolean(raw.shotFile);
  let annotation: Step["annotation"] = null;
  const b = raw.bounds;
  if (hasShot && b && b.length === 4 && b[2] > b[0] && b[3] > b[1]) {
    const padX = (b[2] - b[0]) * 0.06;
    const padY = (b[3] - b[1]) * 0.06;
    const x = clamp01((b[0] - padX) / w);
    const y = clamp01((b[1] - padY) / h);
    const right = clamp01((b[2] + padX) / w);
    const bottom = clamp01((b[3] + padY) / h);
    annotation = {
      id: `ann-${raw.id}`,
      kind: "ellipse",
      r: { x, y, w: Math.max(0.01, right - x), h: Math.max(0.01, bottom - y) },
      confidence: 1,
    };
  }
  const kind: StepKind = raw.kind === "long_click" ? "long_click" : "click";
  return {
    id: raw.id,
    kind,
    title: raw.title,
    description: raw.description,
    key: null,
    shot: hasShot
      ? { file: raw.shotFile!, screenIndex: 0, scaleFactor: 1, frameBounds, mode: "pre" }
      : null,
    target: raw.label
      ? {
          role: kind,
          name: raw.label,
          description: raw.appLabel ?? "",
          path: raw.packageName ?? "",
          bounds: null,
        }
      : null,
    annotation,
    manualAnnotations: [],
    textAnnotations: [],
    redactions: [],
    note: "",
    hidden: false,
    tMs: raw.timeMs,
  };
}
