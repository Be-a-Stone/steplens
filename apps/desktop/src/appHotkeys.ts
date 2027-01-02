import type { AppHotkeySettings } from "./api";
import { isMacPlatform, tokenFromEvent } from "./components/HotkeyRecorder";

export type AppHotkeyKey = keyof AppHotkeySettings;

export type AppHotkeyMeta = {
  key: AppHotkeyKey;
  label: string;
  desc: string;
  group: "导航" | "文件" | "视图" | "录制" | "外观";
};

/// 应用内快捷键清单：仅在 StepLens 主窗口聚焦时生效。
export const APP_HOTKEY_ROWS: AppHotkeyMeta[] = [
  {
    key: "commandPalette",
    label: "命令面板",
    desc: "打开命令面板，搜索并运行工作台命令（F1 同样可用）",
    group: "导航",
  },
  {
    key: "quickOpen",
    label: "快速打开",
    desc: "按名称搜索文档、设置分类与插件",
    group: "导航",
  },
  {
    key: "newDoc",
    label: "新建文档",
    desc: "新建录制文档（先弹出是否启用 Git 的确认）",
    group: "文件",
  },
  {
    key: "closeTab",
    label: "关闭当前标签",
    desc: "关闭当前激活的标签页",
    group: "文件",
  },
  {
    key: "toggleSidebar",
    label: "切换主侧栏",
    desc: "显示 / 隐藏左侧主侧栏",
    group: "视图",
  },
  {
    key: "togglePanel",
    label: "切换底部面板",
    desc: "显示 / 隐藏底部「问题 / 输出 / AI 计划」面板",
    group: "视图",
  },
  {
    key: "toggleBrowser",
    label: "切换内置浏览器",
    desc: "打开 / 关闭右侧内置浏览器面板",
    group: "视图",
  },
  {
    key: "toggleRecording",
    label: "开始 / 停止录制",
    desc: "对当前文档开始录制；录制中再次按下停止并保存步骤",
    group: "录制",
  },
  {
    key: "openWelcome",
    label: "打开欢迎页",
    desc: "切换到欢迎页标签",
    group: "导航",
  },
  {
    key: "openGit",
    label: "源代码管理",
    desc: "显示左侧源代码管理视图（分支、更改与提交）",
    group: "视图",
  },
  {
    key: "openPlugins",
    label: "插件",
    desc: "显示左侧插件视图",
    group: "视图",
  },
  {
    key: "openSettings",
    label: "打开设置",
    desc: "打开或切换到设置标签",
    group: "导航",
  },
  {
    key: "toggleTheme",
    label: "切换主题",
    desc: "在浅色与深色主题之间切换",
    group: "外观",
  },
];

export const APP_HOTKEY_KEYS: AppHotkeyKey[] = APP_HOTKEY_ROWS.map((r) => r.key);

export function defaultAppHotkeys(mac = isMacPlatform()): AppHotkeySettings {
  if (mac) {
    return {
      commandPalette: "Command+Shift+P",
      quickOpen: "Command+P",
      newDoc: "Command+N",
      closeTab: "Command+W",
      toggleSidebar: "Command+B",
      togglePanel: "Command+J",
      toggleBrowser: "Command+Shift+B",
      toggleRecording: "Command+Option+R",
      openWelcome: "Command+Option+W",
      openGit: "Command+Shift+G",
      openPlugins: "Command+Shift+X",
      openSettings: "Command+,",
      toggleTheme: "Command+Option+T",
    };
  }
  return {
    commandPalette: "Ctrl+Shift+P",
    quickOpen: "Ctrl+P",
    newDoc: "Ctrl+N",
    closeTab: "Ctrl+W",
    toggleSidebar: "Ctrl+B",
    togglePanel: "Ctrl+J",
    toggleBrowser: "Ctrl+Shift+B",
    toggleRecording: "Ctrl+Alt+R",
    openWelcome: "Ctrl+Alt+W",
    openGit: "Ctrl+Shift+G",
    openPlugins: "Ctrl+Shift+X",
    openSettings: "Ctrl+,",
    toggleTheme: "Ctrl+Alt+T",
  };
}

/// 规范化快捷键（修饰键顺序与别名统一），用于冲突检测。
export function canonicalHotkey(value: string): string | null {
  const tokens = value
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean);
  if (!tokens.length) return null;
  const mods = new Set<string>();
  let key = "";
  for (const token of tokens) {
    const u = token.toUpperCase();
    if (u === "CTRL" || u === "CONTROL") mods.add("ctrl");
    else if (u === "ALT" || u === "OPTION") mods.add("alt");
    else if (u === "SHIFT") mods.add("shift");
    else if (u === "SUPER" || u === "COMMAND" || u === "CMD" || u === "WIN" || u === "META") {
      mods.add("super");
    } else {
      key = u;
    }
  }
  if (!key) return null;
  return `${["ctrl", "alt", "shift", "super"].filter((m) => mods.has(m)).join("+")}|${key}`;
}

function findCanonicalConflict(entries: { label: string; value: string }[]): string | null {
  const seen = new Map<string, { label: string; value: string }>();
  for (const entry of entries) {
    const raw = entry.value.trim();
    const id = canonicalHotkey(raw);
    if (!id) continue;
    const prev = seen.get(id);
    if (prev) {
      return `快捷键冲突：「${prev.label}」与「${entry.label}」不能使用相同的组合（${raw}）`;
    }
    seen.set(id, { label: entry.label, value: raw });
  }
  return null;
}

/// 应用内快捷键组内冲突（忽略 Ctrl/Control、Command/Super 等别名差异）。
export function findAppHotkeyConflict(
  entries: { label: string; value: string }[],
): string | null {
  return findCanonicalConflict(entries);
}

/// 全局快捷键与应用内快捷键之间的跨组冲突。
export function findCrossHotkeyConflict(
  appEntries: { label: string; value: string }[],
  globalEntries: { label: string; value: string }[],
): string | null {
  const globals = globalEntries
    .map((e) => ({ ...e, id: canonicalHotkey(e.value) }))
    .filter((e): e is { label: string; value: string; id: string } => !!e.id);
  for (const app of appEntries) {
    const id = canonicalHotkey(app.value);
    if (!id) continue;
    const hit = globals.find((g) => g.id === id);
    if (hit) {
      return `快捷键冲突：「全局快捷键 · ${hit.label}」与「应用内快捷键 · ${app.label}」不能使用相同的组合（${app.value.trim()}）`;
    }
  }
  return null;
}

/// 判断键盘事件是否匹配配置的应用内快捷键字符串。
export function eventMatchesAppHotkey(e: KeyboardEvent, value: string): boolean {
  const raw = value.trim();
  if (!raw) return false;
  const want = { ctrl: false, alt: false, shift: false, super: false };
  let key = "";
  for (const token of raw.split("+").map((t) => t.trim()).filter(Boolean)) {
    const u = token.toUpperCase();
    if (u === "CTRL" || u === "CONTROL") want.ctrl = true;
    else if (u === "ALT" || u === "OPTION") want.alt = true;
    else if (u === "SHIFT") want.shift = true;
    else if (u === "SUPER" || u === "COMMAND" || u === "CMD" || u === "WIN" || u === "META") {
      want.super = true;
    } else key = u;
  }
  if (!key) return false;
  if (
    e.ctrlKey !== want.ctrl ||
    e.altKey !== want.alt ||
    e.shiftKey !== want.shift ||
    e.metaKey !== want.super
  ) {
    return false;
  }
  const token = tokenFromEvent(e);
  return !!token && token.toUpperCase() === key;
}
