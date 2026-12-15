import type { IconName } from "./Icon";

export type SettingsCategory =
  | "appearance"
  | "export"
  | "annotation"
  | "ai"
  | "prompts"
  | "hotkeys";

export type SettingsCategoryMeta = {
  id: SettingsCategory;
  label: string;
  desc: string;
  icon: IconName;
};

export const SETTINGS_CATEGORIES: SettingsCategoryMeta[] = [
  { id: "appearance", label: "外观 / 主题", desc: "跟随系统、浅色、深色与工坊", icon: "settings" },
  { id: "export", label: "默认导出目录", desc: "导出文档的默认保存位置", icon: "export" },
  { id: "annotation", label: "自动圈选形状", desc: "录制时自动圈出控件的形状", icon: "crop" },
  { id: "ai", label: "AI 文案", desc: "生成步骤标题与说明的接口配置", icon: "sparkles" },
  { id: "prompts", label: "提示词模板", desc: "作为系统提示词的模板", icon: "doc" },
  { id: "hotkeys", label: "全局快捷键", desc: "开始 / 结束录制的快捷键", icon: "keyboard" },
];

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategory = "appearance";

export function categoryMeta(id: SettingsCategory): SettingsCategoryMeta {
  return SETTINGS_CATEGORIES.find((c) => c.id === id) ?? SETTINGS_CATEGORIES[0];
}
