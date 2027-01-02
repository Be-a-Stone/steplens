import type { IconName } from "./Icon";
import { AI_AUTOMATION_ENABLED } from "../edition";

export type SettingsCategory =
  | "appearance"
  | "overlay"
  | "export"
  | "storage"
  | "annotation"
  | "ai"
  | "screen"
  | "version"
  | "network"
  | "hotkeys"
  | "appHotkeys"
  | "about";

export type SettingsCategoryMeta = {
  id: SettingsCategory;
  label: string;
  desc: string;
  icon: IconName;
};

export const SETTINGS_CATEGORIES: SettingsCategoryMeta[] = [
  { id: "appearance", label: "外观 / 主题", desc: "浅色、深色或跟随系统", icon: "settings" },
  { id: "overlay", label: "悬浮窗", desc: "录制悬浮球展示与自动贴边", icon: "monitor" },
  { id: "export", label: "导出设置", desc: "默认导出位置与保存格式", icon: "export" },
  { id: "storage", label: "数据与存储", desc: "数据目录、迁移与隔离说明", icon: "folder" },
  { id: "annotation", label: "自动圈选形状", desc: "录制时自动圈出控件的形状", icon: "crop" },
  {
    id: "ai",
    label: "AI 文案",
    desc: AI_AUTOMATION_ENABLED
      ? "生成步骤标题与说明的接口配置、浏览器与提示词模板"
      : "生成步骤标题与说明的接口配置与提示词模板",
    icon: "sparkles",
  },
  // 屏幕操控（环境检测与 MCP 服务）仅安装版提供。
  ...(AI_AUTOMATION_ENABLED
    ? [{ id: "screen" as const, label: "屏幕操控", desc: "computer-use 与 Windows CLI 环境检测", icon: "monitor" as const }]
    : []),
  { id: "version", label: "版本检测", desc: "检查最新版本、更新说明与自动安装", icon: "download" },
  { id: "network", label: "网络配置", desc: "更新与网络请求的代理 / PAC 设置", icon: "app" },
  { id: "hotkeys", label: "全局快捷键", desc: "系统级录制、新建与窗口控制快捷键", icon: "keyboard" },
  { id: "appHotkeys", label: "应用内快捷键", desc: "命令面板、标签、面板与导航等应用内操作", icon: "guide" },
  { id: "about", label: "关于", desc: "版本信息与开源仓库", icon: "info" },
];

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategory = "appearance";

export function categoryMeta(id: SettingsCategory): SettingsCategoryMeta {
  return SETTINGS_CATEGORIES.find((c) => c.id === id) ?? SETTINGS_CATEGORIES[0];
}
