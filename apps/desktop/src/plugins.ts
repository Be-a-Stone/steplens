import type { IconName } from "./components/Icon";

export type PluginOutputKind = "csdn" | "wechat" | "pdf" | "slides";

export type PluginDef = {
  id: string;
  name: string;
  desc: string;
  icon: IconName;
  /// 插件产物类型：本地生成 Markdown / HTML，或复用内置 PDF 导出。
  outputKind: PluginOutputKind;
  /// 产物格式展示名。
  formatLabel: string;
  /// 输出文件名后缀（PDF 插件沿用导出命令的标题文件名）。
  fileSuffix: string;
  /// 使用提示与平台限制说明。
  notes: string[];
};

/// 内置插件：全部在本机基于当前文档生成内容或调用本地导出，不依赖 AI 自动操控，
/// 安装版与便携版均可使用。
export const PRESET_PLUGINS: PluginDef[] = [
  {
    id: "wechat",
    name: "微信公众号模板生成",
    desc: "把步骤整理成公众号图文 HTML 草稿",
    icon: "doc",
    outputKind: "wechat",
    formatLabel: "公众号 HTML",
    fileSuffix: ".wechat.html",
    notes: [
      "生成内联样式的公众号图文 HTML，并把截图复制到同目录 shots/ 文件夹。",
      "可在浏览器打开生成的 HTML 后全选复制到公众号编辑器；公众号正文图片需在后台重新上传（JPG/PNG，单张小于 1MB）。",
      "插件仅生成草稿内容，不会自动登录公众号或调用发布接口。",
    ],
  },
  {
    id: "csdn",
    name: "CSDN 文章生成",
    desc: "生成可直接粘贴到 CSDN 的 Markdown 文章",
    icon: "export",
    outputKind: "csdn",
    formatLabel: "CSDN Markdown",
    fileSuffix: ".csdn.md",
    notes: [
      "生成带步骤小节、说明与截图引用的 Markdown 文章，同时把截图复制到同目录 shots/ 文件夹。",
      "CSDN 没有公开的文章发布 API：复制正文后需在 CSDN 编辑器手动上传截图并发布。",
      "插件不会保存 Cookie 或自动登录、发布到 CSDN。",
    ],
  },
  {
    id: "pdf",
    name: "PDF 手册导出",
    desc: "导出为分页排版的 PDF 手册",
    icon: "folder",
    outputKind: "pdf",
    formatLabel: "PDF（.pdf）",
    fileSuffix: ".pdf",
    notes: [
      "复用 StepLens 内置 PDF 导出，把标注、打码与文字合成进截图。",
      "截图会同时复制到导出目录的 shots/ 文件夹，便于后续二次排版。",
    ],
  },
  {
    id: "slides",
    name: "演示大纲生成",
    desc: "生成培训 / 分享用演示大纲",
    icon: "sparkles",
    outputKind: "slides",
    formatLabel: "演示大纲 Markdown",
    fileSuffix: ".slides.md",
    notes: [
      "生成按幻灯片分页的 Markdown 大纲（--- 分隔），可直接用于 Marp、Slidev、飞书文档等。",
      "包含封面、每步一张幻灯片与总结页，截图引用同目录 shots/ 文件夹。",
    ],
  },
];

export const PLUGIN_STORAGE_KEY = "steplens.plugins.enabled";
const DEFAULT_PLUGIN_IDS = ["wechat", "csdn"];

export function findPlugin(id: string): PluginDef | undefined {
  return PRESET_PLUGINS.find((p) => p.id === id);
}

export function loadEnabledPlugins(): PluginDef[] {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(PLUGIN_STORAGE_KEY) : null;
    if (raw) {
      const ids = JSON.parse(raw);
      if (Array.isArray(ids)) {
        return ids
          .map((id) => findPlugin(String(id)))
          .filter((p): p is PluginDef => !!p);
      }
    }
  } catch {
    /* 忽略损坏的本地配置 */
  }
  return DEFAULT_PLUGIN_IDS.map((id) => findPlugin(id)).filter((p): p is PluginDef => !!p);
}

export function saveEnabledPlugins(plugins: PluginDef[]): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        PLUGIN_STORAGE_KEY,
        JSON.stringify(plugins.map((p) => p.id)),
      );
    }
  } catch {
    /* 忽略存储失败 */
  }
}
