/**
 * 移动端本地数据层（Capacitor WebView 内运行）。
 *
 * 桌面端通过 Tauri 命令访问 Rust 后端；移动端用 localStorage 持久化文档与设置，
 * Android 原生壳通过 RecorderBridge 提供屏幕录制步骤与截图，网页预览使用示例数据。
 */

export type Rect = { x: number; y: number; w: number; h: number };
export type AnnotationType = "rect" | "ellipse";

export type Annotation = { id: string; kind: AnnotationType; r: Rect; confidence: number };
export type Redaction = { id: string; r: Rect; kind: "blur" | "fill" };
export type TextAnnotation = { id: string; text: string; x: number; y: number; size: number };

export type Shot = {
  file: string;
  screenIndex: number;
  scaleFactor: number;
  frameBounds: Rect;
  mode: "pre" | "current";
};

export type StepKind =
  | "click"
  | "double_click"
  | "right_click"
  | "long_click"
  | "key_press"
  | "scroll"
  | "type"
  | "focus"
  | "manual";

export type Step = {
  id: string;
  kind: StepKind;
  title: string;
  description: string;
  key: string | null;
  shot: Shot | null;
  target: { role: string; name: string; description: string; path: string; bounds: Rect | null } | null;
  annotation: Annotation | null;
  manualAnnotations: Annotation[];
  textAnnotations: TextAnnotation[];
  redactions: Redaction[];
  note: string;
  hidden: boolean;
  tMs: number;
};

export type Document = {
  schemaVersion: number;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  capture: { appName: string; bundleId: string; windowTitle: string };
  steps: Step[];
};

export type ProjectSummary = {
  id: string;
  title: string;
  updatedAt: string;
  createdAt: string;
  stepCount: number;
  appName: string;
  coverShot: string | null;
};

export type AnnotationShape = "circle" | "square";
export type PromptTemplate = { id: string; name: string; body: string };

export type BackgroundSettings = {
  /// 开始录制成功后自动把 StepLens 切到后台，方便直接操作目标应用。
  autoMoveToBack: boolean;
};

export type Settings = {
  annotationShape: AnnotationShape;
  ai: {
    enabled: boolean;
    endpoint: string;
    apiKey: string;
    model: string;
    promptId: string;
    prompts: PromptTemplate[];
  };
  hotkeys: { start: string; stop: string };
  theme: "system" | "light" | "dark";
  exportDir: string;
  background: BackgroundSettings;
};

export type ExportResult = {
  dir: string;
  html: string;
  markdown: string;
  docx: string;
  pdf: string;
};

export type ExportFormat = "html" | "markdown" | "both" | "docx" | "pdf";

const KEY = "steplens.mobile.v1";

const PLACEHOLDER_SHOT =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
      <rect width="800" height="450" fill="#eceee9"/>
      <rect x="0" y="0" width="800" height="64" fill="#ffffff"/>
      <rect x="0" y="63" width="800" height="1" fill="#d5dad2"/>
      <circle cx="26" cy="32" r="7" fill="#1b7568"/>
      <rect x="44" y="26" width="120" height="12" rx="4" fill="#d5dad2"/>
      <rect x="40" y="96" width="500" height="24" rx="4" fill="#d3dad1"/>
      <rect x="40" y="136" width="360" height="16" rx="4" fill="#e0e5de"/>
      <rect x="40" y="196" width="720" height="196" rx="5" fill="#ffffff" stroke="#d5dad2"/>
      <text x="400" y="300" font-family="Segoe UI, sans-serif" font-size="22" fill="#5f6657" text-anchor="middle">移动端示例截图</text>
    </svg>`,
  );

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix: string) {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}

function step(
  n: number,
  kind: StepKind,
  title: string,
  description: string,
  key: string | null = null,
): Step {
  return {
    id: `s${n}`,
    kind,
    title,
    description,
    key,
    shot: {
      file: `seed-${n}.png`,
      screenIndex: 0,
      scaleFactor: 1,
      frameBounds: { x: 0, y: 0, w: 800, h: 450 },
      mode: "pre",
    },
    target: null,
    annotation: {
      id: `ann-${n}`,
      kind: "ellipse",
      r: { x: 0.62, y: 0.07 + n * 0.045, w: 0.08, h: 0.07 },
      confidence: 1,
    },
    manualAnnotations: [],
    textAnnotations:
      n === 1
        ? [{ id: "t-seed", text: "注意这里", x: 0.42, y: 0.52, size: 0.035 }]
        : [],
    redactions: [],
    note: "",
    hidden: false,
    tMs: n * 1200,
  };
}

function seedDoc(): Document {
  const now = nowIso();
  return {
    schemaVersion: 1,
    id: "mobile-demo",
    title: "如何导出月度报表",
    createdAt: now,
    updatedAt: now,
    capture: {
      appName: "Numbers",
      bundleId: "com.apple.iWork.Numbers",
      windowTitle: "月度报表",
    },
    steps: [
      step(1, "click", "点击「导出」", "在右上角工具栏找到导出按钮。"),
      step(2, "click", "选择报表周期", "在弹窗中选择本月报表。"),
      step(3, "key_press", "按下 Ctrl+S", "使用快捷键保存当前文档。", "Ctrl+S"),
      step(4, "scroll", "滚动页面", "向下滚动查看其余内容。"),
    ],
  };
}

const defaultSettings: Settings = {
  annotationShape: "circle",
  ai: {
    enabled: false,
    endpoint: "https://api.deepseek.com/v1/chat/completions",
    apiKey: "",
    model: "deepseek-chat",
    promptId: "default",
    prompts: [
      { id: "default", name: "默认", body: "你是操作文档撰写助手，输出 {title, description} JSON。" },
      { id: "concise", name: "极简", body: "用最精炼的中文描述这一步。" },
      { id: "detailed", name: "详细", body: "面向新手详细描述这一步。" },
    ],
  },
  hotkeys: { start: "Ctrl+Shift+F9", stop: "Ctrl+Shift+F10" },
  theme: "system",
  exportDir: "共享/StepLens 文档",
  background: { autoMoveToBack: true },
};

type DB = { docs: Document[]; settings: Settings };

/// 旧版本 localStorage 可能缺少新增字段（例如 background）：读取时按默认值补齐。
export function normalizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const base = structuredClone(defaultSettings);
  const input = raw ?? {};
  return {
    ...base,
    ...input,
    ai: { ...base.ai, ...(input.ai ?? {}) },
    hotkeys: { ...base.hotkeys, ...(input.hotkeys ?? {}) },
    background: { ...base.background, ...(input.background ?? {}) },
  };
}

function readDb(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      if (parsed && Array.isArray(parsed.docs) && parsed.settings) {
        return { docs: parsed.docs, settings: normalizeSettings(parsed.settings) };
      }
    }
  } catch {
    /* 忽略损坏数据，回退到种子 */
  }
  const fresh: DB = { docs: [seedDoc()], settings: structuredClone(defaultSettings) };
  writeDb(fresh);
  return fresh;
}

function writeDb(db: DB) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* 忽略存储失败（隐私模式等） */
  }
}

function summary(doc: Document): ProjectSummary {
  return {
    id: doc.id,
    title: doc.title,
    updatedAt: doc.updatedAt,
    createdAt: doc.createdAt,
    stepCount: doc.steps.filter((s) => !s.hidden).length,
    appName: doc.capture.appName,
    coverShot: doc.steps.find((s) => s.shot)?.shot?.file ?? null,
  };
}

function sanitize(title: string) {
  const cleaned = title.replace(/[/\\:*?"<>|]/g, "_").trim();
  return cleaned || "StepLens 文档";
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const api = {
  async listProjects(): Promise<ProjectSummary[]> {
    const db = readDb();
    return [...db.docs]
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .map(summary);
  },

  async createProject(title: string): Promise<Document> {
    const db = readDb();
    const now = nowIso();
    const doc: Document = {
      schemaVersion: 1,
      id: uid("doc"),
      title: title.trim() || "未命名文档",
      createdAt: now,
      updatedAt: now,
      capture: { appName: "", bundleId: "", windowTitle: "" },
      steps: [],
    };
    db.docs.unshift(doc);
    writeDb(db);
    return structuredClone(doc);
  },

  async loadProject(id: string): Promise<Document> {
    const db = readDb();
    const doc = db.docs.find((d) => d.id === id);
    if (!doc) throw new Error("文档不存在");
    return structuredClone(doc);
  },

  async saveProject(doc: Document): Promise<void> {
    const db = readDb();
    const idx = db.docs.findIndex((d) => d.id === doc.id);
    const next = structuredClone(doc);
    next.updatedAt = nowIso();
    if (idx >= 0) db.docs[idx] = next;
    else db.docs.unshift(next);
    writeDb(db);
  },

  async deleteProject(id: string): Promise<void> {
    const db = readDb();
    db.docs = db.docs.filter((d) => d.id !== id);
    writeDb(db);
  },

  async readShot(_id: string, _file: string): Promise<string> {
    return PLACEHOLDER_SHOT;
  },

  async getSettings(): Promise<Settings> {
    return structuredClone(normalizeSettings(readDb().settings));
  },

  async saveSettings(settings: Settings): Promise<void> {
    const db = readDb();
    db.settings = structuredClone(normalizeSettings(settings));
    writeDb(db);
  },

  /** 移动端为演示实现：不写文件，仅返回模拟路径。 */
  async exportProject(id: string, dir: string, format: ExportFormat): Promise<ExportResult> {
    const db = readDb();
    const doc = db.docs.find((d) => d.id === id);
    const name = sanitize(doc?.title ?? "StepLens 文档");
    await delay(420);
    const base = dir.replace(/\/$/, "");
    const wantHtml = format === "html" || format === "both";
    const wantMd = format === "markdown" || format === "both";
    return {
      dir: base,
      html: wantHtml ? `${base}/${name}.html` : "",
      markdown: wantMd ? `${base}/${name}.md` : "",
      docx: format === "docx" ? `${base}/${name}.docx` : "",
      pdf: format === "pdf" ? `${base}/${name}.pdf` : "",
    };
  },
};

export function relTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(iso).toLocaleDateString();
}
