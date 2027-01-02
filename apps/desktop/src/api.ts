import { invoke } from "@tauri-apps/api/core";

export type Rect = { x: number; y: number; w: number; h: number };

export type AnnotationType = "rect" | "ellipse";

export type Annotation = {
  id: string;
  kind: AnnotationType;
  r: Rect;
  confidence: number;
};

export type Redaction = {
  id: string;
  r: Rect;
  kind: "blur" | "fill";
};

export type TextAnnotation = {
  id: string;
  text: string;
  x: number;
  y: number;
  size: number;
};

export type TargetInfo = {
  role: string;
  name: string;
  description: string;
  path: string;
  bounds: Rect | null;
};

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
  | "key_press"
  | "scroll"
  | "type"
  | "focus"
  | "manual"
  | "multi_select"
  | "text_select"
  | "zoom"
  | "drag";

export type SelectionItem = { name: string; role: string; state: string };
export type ZoomInfo = { direction: string; method: string; delta: number };
export type DragInfo = { fromX: number; fromY: number; toX: number; toY: number };
export type StepDetail = {
  selection?: SelectionItem[];
  selectedText?: string | null;
  zoom?: ZoomInfo | null;
  drag?: DragInfo | null;
};

export type Step = {
  id: string;
  kind: StepKind;
  title: string;
  description: string;
  key: string | null;
  shot: Shot | null;
  target: TargetInfo | null;
  annotation: Annotation | null;
  manualAnnotations: Annotation[];
  textAnnotations: TextAnnotation[];
  redactions: Redaction[];
  note: string;
  hidden: boolean;
  tMs: number;
  detail?: StepDetail | null;
};

export type ScreenInfo = {
  index: number;
  scaleFactor: number;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Document = {
  schemaVersion: number;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  capture: { appName: string; bundleId: string; windowTitle: string };
  screens: ScreenInfo[];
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

export type GitChange = {
  path: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
};

export type GitStatus = {
  isRepo: boolean;
  branch: string | null;
  changes: GitChange[];
  hasCommits: boolean;
  ahead: number;
  behind: number;
  repoPath: string | null;
};

export type PermissionReport = {
  ax: boolean;
  screen: boolean;
  input: boolean;
  available: boolean;
  platform: "macos" | "windows" | "unknown";
};

export type AnnotationShape = "circle" | "square";

export type PromptTemplate = { id: string; name: string; body: string };

export type AiSettings = {
  enabled: boolean;
  endpoint: string;
  apiKey: string;
  model: string;
  promptId: string;
  prompts: PromptTemplate[];
};

export type HotkeySettings = {
  start: string;
  stop: string;
  newDoc: string;
  newAi: string;
  toggleWindow: string;
  annotate: string;
};

/// 应用内快捷键：仅在 StepLens 主窗口聚焦时生效；空字符串表示停用。
export type AppHotkeySettings = {
  commandPalette: string;
  quickOpen: string;
  newDoc: string;
  closeTab: string;
  toggleSidebar: string;
  togglePanel: string;
  toggleBrowser: string;
  toggleRecording: string;
  openWelcome: string;
  openGit: string;
  openPlugins: string;
  openSettings: string;
  toggleTheme: string;
};

export type BrowserStatus = {
  open: boolean;
  url: string;
  title: string;
  loading: boolean;
};

export type Theme = "system" | "light" | "dark";

export type ExportFormat = "html" | "markdown" | "both" | "docx" | "pdf";

export type BrowserSolution = "builtin" | "system";

export type ProxyMode = "none" | "system" | "manual" | "pac";

export type NetworkSettings = {
  proxyMode: ProxyMode;
  manualProtocol: string;
  manualHost: string;
  manualPort: number;
  manualUsername: string;
  manualPassword: string;
  pacUrl: string;
};

export type EnvCheck = {
  available: boolean;
  name: string;
  path: string | null;
  version: string | null;
  message: string;
  hint: string | null;
};

export type ScreenControlEnv = {
  computerUse: EnvCheck;
  windowsCli: EnvCheck;
};

export type AppEdition = "installer" | "portable";

export type AppVersionInfo = {
  currentVersion: string;
  edition: AppEdition;
};

export type DataInfo = {
  currentVersion: string;
  edition: AppEdition;
  buildVariant: string;
  exePath: string;
  dataDir: string;
  defaultDataDir: string;
  configuredDataDir: string | null;
  projectsDir: string;
  settingsPath: string;
  pluginsPath: string;
  webviewDataDir: string | null;
};

export type DataDirValidation = {
  path: string;
  valid: boolean;
  exists: boolean;
  writable: boolean;
  sameAsCurrent: boolean;
  sameAsDefault: boolean;
  hasExistingData: boolean;
  nonEmpty: boolean;
  warnings: string[];
  message: string;
};

export type DataDirChangeResult = {
  newDataDir: string;
  migrated: string[];
  skippedWebview: boolean;
  oldDataKept: boolean;
  message: string;
};

export type UpdateCheck = {
  edition: AppEdition;
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  downloadUrl: string | null;
  downloadName: string | null;
  releaseUrl: string;
  releaseNotes: string | null;
  message: string | null;
};

export type UpdateProgress = {
  phase: "downloading" | "downloaded" | "installing";
  downloaded: number;
  total: number | null;
  percent: number | null;
  message: string | null;
};

export type InstallProgress = {
  tool: string;
  phase: string;
  message: string;
  percent: number;
  done: boolean;
  ok: boolean | null;
  path: string | null;
  version: string | null;
  error: string | null;
};

export type InstallResult = {
  tool: string;
  available: boolean;
  path: string | null;
  version: string | null;
  message: string;
};

export type McpStatus = {
  running: boolean;
  host: string;
  port: number;
  url: string;
  configJson: string;
  tools: string[];
  version: string;
};

export type UpdateNotice = { version: string; body: string };

export type AnnotationContext = {
  imageDataUrl: string;
  width: number;
  height: number;
  frame: Rect;
  screenIndex: number;
  scaleFactor: number;
};

export type AnnotationSaveResult = {
  stepIndex: number;
  stepCount: number;
  visibleSteps: number;
  title: string;
};

export type AutoActionType =
  | "open_url"
  | "launch_app"
  | "wait"
  | "type_text"
  | "press_keys"
  | "click_element"
  | "set_value"
  | "download";

export type AutoAction = {
  type: AutoActionType;
  url?: string;
  exe?: string;
  name?: string;
  value?: string;
  file?: string;
  ms?: number;
  text?: string;
  keys?: string;
};

export type AutoStep = { title: string; description?: string; action: AutoAction };
export type AutoPlan = { title: string; steps: AutoStep[] };
export type AutoPlanPreview = { plan: AutoPlan; requiresConfirmation: boolean };

export type OverlaySettings = {
  enabled: boolean;
  showElapsed: boolean;
  showSteps: boolean;
  autoSnap: boolean;
  snapDelaySecs: number;
};

export type RecordingState = {
  active: boolean;
  paused: boolean;
  elapsedMs: number;
  steps: number;
};

export type Settings = {
  annotationShape: AnnotationShape;
  ai: AiSettings;
  hotkeys: HotkeySettings;
  appHotkeys: AppHotkeySettings;
  theme: Theme;
  exportDir: string;
  exportFormat: ExportFormat;
  browser: BrowserSolution;
  overlay: OverlaySettings;
  network: NetworkSettings;
  /// 是否已选择「下次不提示」AI 自动生成测试阶段提示。
  aiAutoTestDismissed: boolean;
  /// 首次进入引导是否已完成（完成或跳过均不再自动弹出）。
  onboardingCompleted: boolean;
};

export const api = {
  checkPermissions: () => invoke<PermissionReport>("check_permissions"),
  requestPermissions: () => invoke<void>("request_permissions"),
  openPermissionSettings: () => invoke<void>("open_permission_settings"),
  openPermissionPage: (kind: "ax" | "screen" | "input") =>
    invoke<void>("open_permission_page", { kind }),
  openExternal: (url: string) => invoke<void>("open_external", { url }),
  openPath: (path: string) => invoke<void>("open_path", { path }),
  revealPath: (path: string) => invoke<void>("reveal_path", { path }),
  getUpdateNotice: () => invoke<UpdateNotice | null>("get_update_notice"),
  ackUpdate: (version: string) => invoke<void>("ack_update", { version }),
  getAppVersion: () => invoke<AppVersionInfo>("get_app_version"),
  getDataInfo: () => invoke<DataInfo>("get_data_info"),
  validateDataDir: (path: string) => invoke<DataDirValidation>("validate_data_dir", { path }),
  setDataDir: (path: string, migrate: boolean) =>
    invoke<DataDirChangeResult>("set_data_dir", { path, migrate }),
  restartApp: () => invoke<void>("restart_app"),
  checkUpdate: () => invoke<UpdateCheck>("check_update"),
  downloadUpdate: (url: string, fileName: string) =>
    invoke<string>("download_update", { url, fileName }),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  loadPlugins: () => invoke<string[] | null>("load_plugins"),
  savePlugins: (plugins: string[]) => invoke<void>("save_plugins", { plugins }),
  setHotkeysSuspended: (suspended: boolean) =>
    invoke<void>("set_hotkeys_suspended", { suspended }),
  browserStatus: () => invoke<BrowserStatus>("browser_status"),
  browserNavigate: (url: string) => invoke<BrowserStatus>("browser_navigate", { url }),
  browserBack: () => invoke<void>("browser_back"),
  browserForward: () => invoke<void>("browser_forward"),
  browserReload: () => invoke<void>("browser_reload"),
  browserSetBounds: (x: number, y: number, width: number, height: number) =>
    invoke<void>("browser_set_bounds", { x, y, width, height }),
  browserShow: () => invoke<void>("browser_show"),
  browserHide: () => invoke<void>("browser_hide"),
  browserClose: () => invoke<BrowserStatus>("browser_close"),
  checkScreenControlEnv: () => invoke<ScreenControlEnv>("check_screen_control_env"),
  checkBrowserControl: (browser: BrowserSolution) =>
    invoke<EnvCheck>("check_browser_control", { browser }),
  installScreenTool: (tool: "computer_use" | "windows_cli") =>
    invoke<InstallResult>("install_screen_tool", { tool }),
  mcpStatus: () => invoke<McpStatus>("mcp_status"),
  mcpStart: () => invoke<McpStatus>("mcp_start"),
  mcpStop: () => invoke<McpStatus>("mcp_stop"),
  mcpCopyConfig: () => invoke<void>("mcp_copy_config"),
  copyText: (text: string) => invoke<void>("copy_text", { text }),
  openAnnotation: () => invoke<AnnotationContext>("open_annotation"),
  getAnnotationContext: () => invoke<AnnotationContext>("get_annotation_context"),
  saveAnnotation: (dataUrl: string) =>
    invoke<AnnotationSaveResult>("save_annotation", { dataUrl }),
  cancelAnnotation: () => invoke<void>("cancel_annotation"),
  generateAiCopy: (projectId: string, mode: "overwrite" | "refine") =>
    invoke<number>("generate_ai_copy", { projectId, mode }),
  planAutoGenerate: (requirement: string) =>
    invoke<AutoPlanPreview>("plan_auto_generate", { requirement }),
  runAutoGenerate: (plan: AutoPlan) => invoke<string>("run_auto_generate", { plan }),
  listProjects: () => invoke<ProjectSummary[]>("list_projects"),
  createProject: (title: string) => invoke<Document>("create_project", { title }),
  loadProject: (id: string) => invoke<Document>("load_project", { id }),
  saveProject: (doc: Document) => invoke<void>("save_project", { doc }),
  deleteProject: (id: string) => invoke<void>("delete_project", { id }),
  gitStatus: (projectId: string) => invoke<GitStatus>("git_status", { projectId }),
  gitInit: (projectId: string) => invoke<GitStatus>("git_init", { projectId }),
  gitStage: (projectId: string, paths: string[]) =>
    invoke<GitStatus>("git_stage", { projectId, paths }),
  gitUnstage: (projectId: string, paths: string[]) =>
    invoke<GitStatus>("git_unstage", { projectId, paths }),
  gitCommit: (projectId: string, message: string) =>
    invoke<GitStatus>("git_commit", { projectId, message }),
  readShot: (id: string, file: string) => invoke<string>("read_shot", { id, file }),
  addAnnotation: (id: string, stepId: string, rect: Rect, ellipse = false) =>
    invoke<Document>("add_annotation", { id, stepId, rect, ellipse }),
  addRedaction: (id: string, stepId: string, rect: Rect) =>
    invoke<Document>("add_redaction", { id, stepId, rect }),
  clearAnnotations: (id: string, stepId: string) =>
    invoke<Document>("clear_annotations", { id, stepId }),
  startRecording: (projectId: string) =>
    invoke<void>("start_recording", { projectId }),
  stopRecording: () => invoke<void>("stop_recording"),
  recordingActive: () => invoke<boolean>("recording_active"),
  recordingState: () => invoke<RecordingState>("recording_state"),
  setRecordingPaused: (paused: boolean) =>
    invoke<RecordingState>("set_recording_paused", { paused }),
  exportProject: (id: string, dir: string, format: string) =>
    invoke<{ dir: string; html: string; markdown: string; docx: string; pdf: string }>(
      "export_project",
      { id, dir, format },
    ),
  writePluginOutput: (
    id: string,
    dir: string,
    fileName: string,
    content: string,
    copyShots: boolean,
  ) =>
    invoke<string>("write_plugin_output", {
      id,
      dir,
      fileName,
      content,
      copyShots,
    }),
};