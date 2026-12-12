import type { IconName } from "./components/Icon";

export type PluginDef = {
  id: string;
  name: string;
  desc: string;
  icon: IconName;
};

/// 预置插件示例（本轮仅 UI 占位，不连接真实生成能力）。
export const PRESET_PLUGINS: PluginDef[] = [
  {
    id: "wechat",
    name: "微信公众号模板生成",
    desc: "把步骤整理成公众号图文草稿",
    icon: "doc",
  },
  {
    id: "csdn",
    name: "CSDN 文章生成",
    desc: "生成可直接发布的 CSDN 博客文章",
    icon: "export",
  },
  {
    id: "pdf",
    name: "PDF 手册导出",
    desc: "导出为分页排版的 PDF 手册",
    icon: "folder",
  },
  {
    id: "slides",
    name: "演示大纲生成",
    desc: "生成培训/分享用演示大纲",
    icon: "sparkles",
  },
];
