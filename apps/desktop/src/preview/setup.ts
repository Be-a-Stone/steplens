/**
 * 浏览器预览兼容层（dev-only）。
 *
 * 仅在非 Tauri 环境（window.__TAURI_INTERNALS__ 不存在）时被 main.tsx 动态加载，
 * 通过 Tauri 官方 `mocks` 注入 IPC / 窗口元数据，让现有组件在普通浏览器里
 * 也能渲染（Home / Editor / Overlay），并返回可预览的示例数据。
 *
 * Tauri 运行时不会加载本模块；生产打包行为不变。
 */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Document, GitChange, GitStatus, Rect, Settings, Step } from "../api";
import { defaultAppHotkeys } from "../appHotkeys";

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

const PLACEHOLDER_SHOT =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
      <rect width="800" height="450" fill="#eceee9"/>
      <rect x="40" y="30" width="720" height="60" rx="6" fill="#ffffff" stroke="#d5dad2"/>
      <rect x="640" y="42" width="96" height="36" rx="5" fill="#0a789b"/>
      <rect x="40" y="120" width="460" height="24" rx="4" fill="#d3dad1"/>
      <rect x="40" y="160" width="360" height="16" rx="4" fill="#e0e5de"/>
      <rect x="40" y="220" width="720" height="180" rx="6" fill="#ffffff" stroke="#d5dad2"/>
      <text x="400" y="320" font-family="Segoe UI, sans-serif" font-size="22" fill="#7f8c83" text-anchor="middle">预览截图占位</text>
    </svg>`,
  );

function makeStep(
  id: string,
  kind: Step["kind"],
  title: string,
  description: string,
  withShot: boolean,
): Step {
  return {
    id,
    kind,
    title,
    description,
    key: kind === "key_press" ? "Ctrl+S" : null,
    shot: withShot
      ? {
          file: `${id}.png`,
          screenIndex: 0,
          scaleFactor: 1,
          frameBounds: rect(0, 0, 1600, 900),
          mode: "pre",
        }
      : null,
    target: {
      role: "Button",
      name: title,
      description: "",
      path: "主窗口 > 工具栏",
      bounds: rect(640, 80, 140, 44),
    },
    annotation: withShot
      ? { id: `ann-${id}`, kind: "ellipse", r: rect(0.4, 0.09, 0.09, 0.05), confidence: 1 }
      : null,
    manualAnnotations: [],
    textAnnotations: [],
    redactions: [],
    note: "",
    hidden: false,
    tMs: 1200,
  };
}

function makeDoc(id = "preview-doc", title = "如何导出月度报表"): Document {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id,
    title,
    createdAt: now,
    updatedAt: now,
    capture: {
      appName: "Numbers",
      bundleId: "com.apple.iWork.Numbers",
      windowTitle: "月度报表",
    },
    screens: [{ index: 0, scaleFactor: 1, x: 0, y: 0, w: 1600, h: 900 }],
    steps: [
      makeStep("s1", "click", "点击「导出」", "在右上角工具栏找到导出按钮。", true),
      makeStep("s2", "click", "选择报表周期", "在弹窗中选择本月报表。", true),
      makeStep("s3", "key_press", "按下 Ctrl+S", "使用快捷键保存当前文档。", true),
      makeStep("s4", "scroll", "滚动页面", "向下滚动查看其余内容。", true),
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
  hotkeys: /Mac/i.test(typeof navigator !== "undefined" ? navigator.platform || "" : "")
    ? {
        start: "Command+Shift+F9",
        stop: "Command+Shift+F10",
        newDoc: "Command+Shift+F8",
        newAi: "Command+Shift+F7",
        toggleWindow: "Command+Shift+F11",
        annotate: "Command+Shift+F6",
      }
    : {
        start: "Ctrl+Shift+F9",
        stop: "Ctrl+Shift+F10",
        newDoc: "Ctrl+Shift+F8",
        newAi: "Ctrl+Shift+F7",
        toggleWindow: "Ctrl+Shift+F11",
        annotate: "Ctrl+Shift+F6",
      },
  appHotkeys: defaultAppHotkeys(
    /Mac/i.test(typeof navigator !== "undefined" ? navigator.platform || "" : ""),
  ),
  theme: "light",
  exportDir: "~/Downloads",
  exportFormat: "html",
  browser: "builtin",
  overlay: {
    enabled: true,
    showElapsed: true,
    showSteps: true,
    autoSnap: true,
    snapDelaySecs: 5,
  },
  network: {
    proxyMode: "none",
    manualProtocol: "http",
    manualHost: "",
    manualPort: 8080,
    manualUsername: "",
    manualPassword: "",
    pacUrl: "",
  },
  aiAutoTestDismissed: false,
  onboardingCompleted: false,
};

let settings: Settings = structuredClone(defaultSettings);
let mcpRunning = false;
let mockBrowser = { open: false, url: "", title: "", loading: false };
let previewDataDir = "C:\\Users\\Admin\\AppData\\Local\\Programs\\StepLens\\StepLensData";
const PREVIEW_DEFAULT_DATA_DIR = "C:\\Users\\Admin\\AppData\\Local\\Programs\\StepLens\\StepLensData";
let previewConfiguredDataDir: string | null = null;
function previewMcpStatus() {
  const url = "http://127.0.0.1:18756/mcp";
  return {
    running: mcpRunning,
    host: "127.0.0.1",
    port: 18756,
    url,
    configJson: JSON.stringify(
      { mcpServers: { stepslens: { type: "http", url } } },
      null,
      2,
    ),
    tools: ["sl_status", "sl_screenshot", "sl_launch_app", "sl_click_element", "sl_set_value", "sl_type_text", "sl_press_keys", "sl_wait"],
    version: "1.0.0-beta.4",
  };
}

const DOC_STORAGE_KEY = "steplens.preview.doc";

function loadPreviewDoc(): Document {
  try {
    const raw = localStorage.getItem(DOC_STORAGE_KEY);
    if (raw) {
      const d = JSON.parse(raw) as Document;
      if (d && d.id && Array.isArray(d.steps)) return d;
    }
  } catch {
    /* 忽略损坏数据 */
  }
  return makeDoc();
}

function persistDoc() {
  try {
    localStorage.setItem(DOC_STORAGE_KEY, JSON.stringify(currentDoc));
  } catch {
    /* 忽略存储失败 */
  }
}

let currentDoc: Document = loadPreviewDoc();

// ---- 预览 Git 仓库：按项目 id 维护一份内存/本地存储状态 ----
type PreviewGitRepo = {
  branch: string;
  hasCommits: boolean;
  changes: GitChange[];
};

const GIT_STORAGE_KEY = "steplens.preview.git";

function loadPreviewGit(): Record<string, PreviewGitRepo> {
  try {
    const raw = localStorage.getItem(GIT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, PreviewGitRepo>;
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    /* 忽略损坏的预览 Git 状态 */
  }
  return {};
}

function persistPreviewGit() {
  try {
    localStorage.setItem(GIT_STORAGE_KEY, JSON.stringify(previewGit));
  } catch {
    /* 忽略存储失败 */
  }
}

let previewGit: Record<string, PreviewGitRepo> = loadPreviewGit();

function previewGitStatus(projectId: string): GitStatus {
  const repo = previewGit[projectId];
  if (!repo) {
    return {
      isRepo: false,
      branch: null,
      changes: [],
      hasCommits: false,
      ahead: 0,
      behind: 0,
      repoPath: null,
    };
  }
  return {
    isRepo: true,
    branch: repo.branch,
    changes: structuredClone(repo.changes),
    hasCommits: repo.hasCommits,
    ahead: 0,
    behind: 0,
    repoPath: `${previewDataDir}\\projects\\${projectId}`,
  };
}

function previewGitRepo(projectId: string): PreviewGitRepo {
  const repo = previewGit[projectId];
  if (!repo) throw new Error("当前项目尚未初始化 Git 仓库");
  return repo;
}

function handle(cmd: string, args: any): unknown {
  switch (cmd) {
    // ---- 检查类 ----
    case "check_permissions":
      return { ax: true, screen: true, input: true, available: true, platform: "windows" };
    case "recording_active":
      return false;
    case "recording_state":
      return { active: false, paused: false, elapsedMs: 0, steps: 0 };
    case "set_recording_paused":
      return { active: false, paused: false, elapsedMs: 0, steps: 0 };
    case "get_settings":
      return structuredClone(settings);
    case "save_settings":
      settings = structuredClone(args.settings);
      return null;
    case "load_plugins": {
      try {
        const raw = localStorage.getItem("steplens.plugins.enabled");
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
    case "save_plugins":
      localStorage.setItem("steplens.plugins.enabled", JSON.stringify(args?.plugins ?? []));
      return null;
    case "browser_status":
      return { ...mockBrowser };
    case "browser_navigate": {
      const raw = String(args?.url ?? "").trim();
      mockBrowser = { open: true, url: raw, title: raw, loading: false };
      return { ...mockBrowser };
    }
    case "browser_back":
    case "browser_forward":
    case "browser_reload":
    case "browser_set_bounds":
    case "browser_show":
    case "browser_hide":
      return null;
    case "browser_close":
      mockBrowser = { open: false, url: "", title: "", loading: false };
      return { ...mockBrowser };
    case "check_screen_control_env":
      return {
        computerUse: {
          available: true,
          name: "computer-use（agent-desktop）",
          path: "C:\\Tools\\agent-desktop.exe",
          version: "1.0.2",
          message: "computer-use CLI 可用（windows），桌面步骤将优先通过它执行",
          hint: null,
        },
        windowsCli: {
          available: false,
          name: "Windows CLI（wincli）",
          path: null,
          version: null,
          message: "未检测到 Windows CLI（wincli）",
          hint: "请安装 wincli（Windows automation CLI）并加入 PATH，或通过环境变量 STEPLENS_WINDOWS_CLI_BIN 指定可执行文件路径",
        },
      };
    case "check_browser_control":
      if (args?.browser === "system") {
        return {
          available: false,
          name: "系统默认浏览器控制扩展",
          path: null,
          version: null,
          message: "未检测到系统默认浏览器的控制扩展",
          hint: "请在默认浏览器（Chrome / Edge）中安装 StepLens 浏览器控制扩展后重新检测，或改用内置浏览器",
        };
      }
      return {
        available: true,
        name: "内置浏览器控制脚本",
        path: "内置（随 StepLens 应用提供）",
        version: "1.0.0-beta.4",
        message: "内置浏览器控制脚本已就绪，无需额外安装",
        hint: null,
      };
    case "get_update_notice":
      return null;
    case "ack_update":
      return null;
    case "get_app_version":
      return { currentVersion: "1.0.0-beta.4", edition: "installer" };
    case "get_data_info":
      return {
        currentVersion: "1.0.0-beta.4",
        edition: "installer",
        buildVariant: "full",
        exePath: "C:\\Users\\Admin\\AppData\\Local\\Programs\\StepLens\\StepLens.exe",
        dataDir: previewDataDir,
        defaultDataDir: PREVIEW_DEFAULT_DATA_DIR,
        configuredDataDir: previewConfiguredDataDir,
        projectsDir: `${previewDataDir}\\projects`,
        settingsPath: `${previewDataDir}\\settings.json`,
        pluginsPath: `${previewDataDir}\\plugins.json`,
        webviewDataDir: `${previewDataDir}\\webview`,
      };
    case "validate_data_dir": {
      const path = String(args?.path ?? "").trim();
      const sameCurrent = path.toLowerCase() === previewDataDir.toLowerCase();
      const valid = !!path && !sameCurrent;
      return {
        path,
        valid,
        exists: valid,
        writable: valid,
        sameAsCurrent: sameCurrent,
        sameAsDefault: path.toLowerCase() === PREVIEW_DEFAULT_DATA_DIR.toLowerCase(),
        hasExistingData: false,
        nonEmpty: false,
        warnings: [],
        message: sameCurrent ? "该目录已是当前数据目录" : valid ? "目录可用" : "请选择数据存放目录",
      };
    }
    case "set_data_dir": {
      const path = String(args?.path ?? "").trim();
      previewConfiguredDataDir = path.toLowerCase() === "c:\\users\\admin\\appdata\\roaming\\stepslens" ? null : path;
      return {
        newDataDir: path,
        migrated: args?.migrate ? ["projects", "settings.json", "plugins.json"] : [],
        skippedWebview: true,
        oldDataKept: true,
        message: "预览模式：已保存数据目录设置，请重启 StepLens 使设置生效。",
      };
    }
    case "restart_app":
      return null;
    case "check_update":
      return {
        edition: "installer",
        currentVersion: "1.0.0-beta.4",
        latestVersion: "1.0.0-beta.5",
        hasUpdate: true,
        downloadUrl:
          "https://github.com/Be-a-Stone/steplens/releases/download/v1.0.0-beta.5/StepLens_1.0.0-beta.5_x64-setup.exe",
        downloadName: "StepLens_1.0.0-beta.5_x64-setup.exe",
        releaseUrl: "https://github.com/Be-a-Stone/steplens/releases/tag/v1.0.0-beta.5",
        releaseNotes:
          "### 新增\n- 首次使用引导第 2 步改为主题选择（浅色 / 深色，立即生效）\n- 内置浏览器右侧面板与全局 / 应用内两类快捷键设置\n- 介绍说明文字改为悬浮延迟问号提示图标\n- Windows 安装版默认数据目录改为安装目录下 StepLensData/\n\n### 修复\n- 录制事件管线单写者串行化，修复并发丢步与 Windows 钩子阻塞",
        message: null,
      };
    case "download_update":
      return `~/Downloads/${args?.fileName ?? "StepLens-setup.exe"}`;
    case "install_screen_tool": {
      const tool = String(args?.tool ?? "");
      return {
        tool,
        available: true,
        path: tool === "windows_cli" ? "C:\\Tools\\wincli\\wincli.exe" : "C:\\Tools\\agent-desktop\\agent-desktop.exe",
        version: "预览模拟版本",
        message: "工具已安装并自动配置（预览模拟）",
      };
    }
    case "mcp_status":
      return previewMcpStatus();
    case "mcp_start":
      mcpRunning = true;
      return previewMcpStatus();
    case "mcp_stop":
      mcpRunning = false;
      return previewMcpStatus();
    case "mcp_copy_config":
      return null;
    case "copy_text":
      return null;
    case "open_annotation":
      throw new Error("浏览器预览不支持屏幕标注");
    case "get_annotation_context":
      throw new Error("浏览器预览不支持屏幕标注");
    case "save_annotation":
      return { stepIndex: 0, stepCount: 1, visibleSteps: 1, title: "屏幕标注" };
    case "cancel_annotation":
      return null;

    // ---- 项目 / 文档 ----
    case "list_projects":
      return [
        {
          id: currentDoc.id,
          title: currentDoc.title,
          updatedAt: currentDoc.updatedAt,
          createdAt: currentDoc.createdAt,
          stepCount: currentDoc.steps.filter((s) => !s.hidden).length,
          appName: currentDoc.capture.appName,
          coverShot: currentDoc.steps[0]?.shot?.file ?? null,
        },
      ];
    case "create_project":
      currentDoc = makeDoc(`preview-${Date.now()}`, args?.title || "未命名文档");
      persistDoc();
      return structuredClone(currentDoc);
    case "load_project":
      return structuredClone(currentDoc);
    case "save_project":
      currentDoc = structuredClone(args.doc);
      persistDoc();
      return null;
    case "delete_project":
      if (args?.id) {
        delete previewGit[String(args.id)];
        persistPreviewGit();
      }
      if (args?.id === currentDoc.id) {
        currentDoc = makeDoc();
        persistDoc();
      }
      return null;

    // ---- Git 管理 ----
    case "git_status":
      return previewGitStatus(String(args?.projectId ?? ""));
    case "git_init": {
      const projectId = String(args?.projectId ?? "");
      if (!projectId) throw new Error("缺少项目 id");
      if (!previewGit[projectId]) {
        previewGit[projectId] = {
          branch: "main",
          hasCommits: false,
          changes: [
            {
              path: "document.json",
              indexStatus: "?",
              worktreeStatus: "?",
              staged: false,
              unstaged: false,
              untracked: true,
              conflicted: false,
            },
          ],
        };
        persistPreviewGit();
      }
      return previewGitStatus(projectId);
    }
    case "git_stage": {
      const projectId = String(args?.projectId ?? "");
      const repo = previewGitRepo(projectId);
      const paths: string[] = Array.isArray(args?.paths) ? args.paths.map(String) : [];
      const wanted = new Set(paths);
      for (const change of repo.changes) {
        if (!wanted.has(change.path)) continue;
        if (change.untracked) {
          change.indexStatus = "A";
          change.worktreeStatus = " ";
          change.staged = true;
          change.unstaged = false;
          change.untracked = false;
        } else if (change.unstaged) {
          change.indexStatus = change.indexStatus === "?" ? "A" : "M";
          change.worktreeStatus = " ";
          change.staged = true;
          change.unstaged = false;
        }
      }
      persistPreviewGit();
      return previewGitStatus(projectId);
    }
    case "git_unstage": {
      const projectId = String(args?.projectId ?? "");
      const repo = previewGitRepo(projectId);
      const paths: string[] = Array.isArray(args?.paths) ? args.paths.map(String) : [];
      const wanted = new Set(paths);
      for (const change of repo.changes) {
        if (!wanted.has(change.path) || !change.staged) continue;
        if (repo.hasCommits) {
          change.indexStatus = " ";
          change.worktreeStatus = "M";
          change.staged = false;
          change.unstaged = true;
        } else {
          change.indexStatus = "?";
          change.worktreeStatus = "?";
          change.staged = false;
          change.unstaged = false;
          change.untracked = true;
        }
      }
      persistPreviewGit();
      return previewGitStatus(projectId);
    }
    case "git_commit": {
      const projectId = String(args?.projectId ?? "");
      const repo = previewGitRepo(projectId);
      const message = String(args?.message ?? "").trim();
      if (!message) throw new Error("提交信息不能为空");
      if (!repo.changes.some((c) => c.staged)) {
        throw new Error("没有暂存的更改，请先暂存要提交的文件");
      }
      repo.hasCommits = true;
      repo.changes = repo.changes
        .filter((c) => !c.staged)
        .map((c) => ({ ...c, staged: false }));
      persistPreviewGit();
      return previewGitStatus(projectId);
    }

    case "read_shot":
      return PLACEHOLDER_SHOT;

    // ---- 标注 ----
    case "add_annotation": {
      const step = currentDoc.steps.find((s) => s.id === args.stepId);
      if (step) {
        step.manualAnnotations.push({
          id: `a-${Date.now()}`,
          kind: args.ellipse ? "ellipse" : "rect",
          r: args.rect,
          confidence: 1,
        });
      }
      return structuredClone(currentDoc);
    }
    case "add_redaction": {
      const step = currentDoc.steps.find((s) => s.id === args.stepId);
      if (step) step.redactions.push({ id: `r-${Date.now()}`, r: args.rect, kind: "blur" });
      return structuredClone(currentDoc);
    }
    case "clear_annotations": {
      const step = currentDoc.steps.find((s) => s.id === args.stepId);
      if (step) {
        step.manualAnnotations = [];
        step.redactions = [];
      }
      return structuredClone(currentDoc);
    }

    // ---- 录制 / 导出 / AI ----
    case "start_recording":
    case "stop_recording":
    case "request_permissions":
    case "open_permission_page":
    case "open_permission_settings":
    case "open_external":
    case "open_path":
    case "reveal_path":
      return null;
    case "generate_ai_copy":
      return 0;
    case "plan_auto_generate":
      return {
        plan: {
          title: "生成一个 Java 环境配置教程",
          steps: [
            {
              title: "打开 Adoptium 下载页",
              description: "在浏览器打开官方下载页",
              action: { type: "open_url", url: "https://adoptium.net/" },
            },
            { title: "等待页面加载", action: { type: "wait", ms: 1200 } },
            {
              title: "下载安装包",
              description: "下载到系统下载目录（预览模拟）",
              action: { type: "download", url: "https://example.com/jdk.msi", file: "jdk.msi" },
            },
          ],
        },
        requiresConfirmation: true,
      };
    case "run_auto_generate": {
      const title = args?.plan?.title || "AI 生成教程";
      currentDoc = makeDoc(`preview-${Date.now()}`, title);
      persistDoc();
      return currentDoc.id;
    }
    case "export_project":
      return {
        dir: "~/Downloads/StepLens 文档",
        html: "~/Downloads/StepLens 文档/StepLens 文档.html",
        markdown: "~/Downloads/StepLens 文档/StepLens 文档.md",
        docx: "~/Downloads/StepLens 文档/StepLens 文档.docx",
        pdf: "~/Downloads/StepLens 文档/StepLens 文档.pdf",
      };
    case "write_plugin_output":
      return `${args?.dir || "~/Downloads"}/${args?.fileName || "plugin-output.txt"}`;

    // ---- 插件调用 ----
    case "plugin:event|listen":
      // 返回一个 eventId，listen() 会据此返回 unlisten。
      return args?.handler ?? 1;
    case "plugin:event|unlisten":
      return null;
    case "plugin:dialog|open":
    case "plugin:dialog|save":
      return null;
    case "plugin:dialog|message":
      return null;
    default:
      return null;
  }
}

/** 安装浏览器预览的 Tauri 兼容层。 */
export async function setupBrowserPreview() {
  // 让 getCurrentWindow().label 安全返回 "main"。
  mockWindows("main");
  // 拦截所有 IPC 调用，返回预览数据。
  mockIPC((cmd, args) => handle(cmd, args));
  (window as unknown as { __STEPLENS_PREVIEW__?: boolean }).__STEPLENS_PREVIEW__ = true;
  // eslint-disable-next-line no-console
  console.info("[StepLens] 浏览器预览模式：使用模拟数据（非 Tauri 运行时）");
}
