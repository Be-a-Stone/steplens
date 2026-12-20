import type { IconName } from "./components/Icon";

export type PluginOutputKind = "csdn" | "article" | "wechat" | "pdf" | "slides";

export type PluginPublish = {
  /// 平台名称。
  platform: string;
  /// 发布方式说明：桌面端只做辅助准备，不自动登录/提交发布。
  mode: "assisted" | "manual";
  modeLabel: string;
  /// 平台官方能力与限制摘要（展示给用户）。
  capability: string;
  /// 平台编辑器 / 后台地址（可选）。
  editorUrl?: string;
  /// 桌面端一键发布准备动作。
  action: "clipboard-open" | "preview-open";
  actionLabel: string;
  /// 用户确认文案（必须勾选后才能执行发布准备动作）。
  confirmText: string;
  /// 发布步骤清单（展示给用户并在发布包中生成说明）。
  steps: string[];
  /// 打开编辑器/后台按钮文案。
  openLabel: string;
  /// 执行一键动作时是否自动打开平台页面。
  openEditorAfter?: boolean;
};

export type PluginFaq = {
  q: string;
  a: string;
};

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
  /// 功能亮点（插件中心与详情页展示）。
  highlights: string[];
  /// 本地工具类插件的使用步骤。
  usageSteps?: string[];
  /// 使用提示与平台限制说明。
  notes: string[];
  /// 常见问题（可折叠展示）。
  faq?: PluginFaq[];
  /// 面向快速发布宣传的平台辅助发布配置（可选）。
  publish?: PluginPublish;
};

/// 内置插件：全部在本机基于当前文档生成内容或调用本地导出，不依赖 AI 自动操控，
/// 安装版与便携版均可使用。发布环节仅在用户确认后复制正文 / 打开平台页面，
/// 不保存 Cookie、不自动登录、不调用未授权接口自动发布。
export const PRESET_PLUGINS: PluginDef[] = [
  {
    id: "csdn",
    name: "CSDN 文章生成",
    desc: "生成 Markdown 并一键复制到 CSDN 编辑器",
    icon: "export",
    outputKind: "article",
    formatLabel: "CSDN Markdown",
    fileSuffix: ".csdn.md",
    highlights: [
      "一键复制 Markdown 正文",
      "自动保存发布包与 shots/ 截图",
      "直接打开 CSDN Markdown 编辑器",
      "不保存 Cookie / 不自动发布",
    ],
    notes: [
      "生成带步骤小节、说明与截图引用的 Markdown 文章，同时把截图复制到同目录 shots/ 文件夹。",
      "CSDN 没有公开的文章发布 API：一键动作只复制正文并打开 CSDN Markdown 编辑器，需登录后手动上传截图并确认发布。",
      "插件不会保存 Cookie 或自动登录、自动发布到 CSDN。",
    ],
    faq: [
      {
        q: "为什么插件不直接自动发布到 CSDN？",
        a: "CSDN 没有公开写入 API，调用内部签名接口或自动操作浏览器可能违反平台规则并触发风控。插件只负责准备内容并打开编辑器，由你登录并确认发布。",
      },
      {
        q: "Markdown 里的截图需要手动上传吗？",
        a: "是的。发布包会生成 shots/ 文件夹并保存全部截图；在 CSDN 编辑器中按步骤插入或批量上传即可。",
      },
    ],
    publish: {
      platform: "CSDN",
      mode: "assisted",
      modeLabel: "辅助发布",
      capability: "无官方公开写入 API；辅助复制正文并打开编辑器，用户登录后上传截图并确认发布。",
      editorUrl: "https://editor.csdn.net/md/",
      action: "clipboard-open",
      actionLabel: "复制正文并打开 CSDN 编辑器",
      confirmText:
        "我了解 CSDN 没有公开写入 API：插件只会复制 Markdown 正文并打开编辑器，截图需我手动上传，最终发布由我在 CSDN 页面确认。",
      steps: [
        "点击一键发布准备：自动保存发布包、复制 Markdown 正文并打开 CSDN 编辑器。",
        "如尚未登录，请先在页面完成登录。",
        "在编辑器中粘贴正文，按需填写标题（5–100 字）、摘要（≤256 字）与标签（≤5 个）。",
        "从发布包的 shots/ 文件夹上传步骤截图。",
        "检查预览后手动点击发布。",
      ],
      openLabel: "打开 CSDN 编辑器",
      openEditorAfter: true,
    },
  },
  {
    id: "wechat",
    name: "微信公众号模板生成",
    desc: "生成公众号图文 HTML 与本地预览，快速粘贴发布",
    icon: "doc",
    outputKind: "wechat",
    formatLabel: "公众号 HTML",
    fileSuffix: ".wechat.html",
    highlights: [
      "内联样式公众号图文 HTML",
      "一键生成发布包并打开本地预览",
      "保留高亮 / 打码 / 文字标注",
      "不保存 AppSecret / 不自动发布",
    ],
    notes: [
      "生成内联样式的公众号图文 HTML，并把截图复制到同目录 shots/ 文件夹。",
      "公众号正文图片需在后台重新上传（JPG/PNG，单张小于 1MB）；官方草稿 API 需 AppID/AppSecret 与服务器端调用，桌面插件不保存凭据。",
      "插件仅生成草稿与本地预览，不自动登录、不调用公众号发布接口。",
    ],
    faq: [
      {
        q: "公众号正文图片为什么需要重新上传？",
        a: "公众号正文图片必须使用微信后台或 uploadimg 接口托管的 URL，外部或本地图片会被过滤；插件会把截图放进 shots/，请在公众号后台上传（单张 JPG/PNG 小于 1MB）。",
      },
      {
        q: "可以自动创建公众号草稿吗？",
        a: "官方提供 draft/add 等草稿接口，但需要 AppID/AppSecret、服务器端调用与 IP 白名单。桌面插件不保存凭据；如需自动建草稿，请使用外部官方 API 工具并仅保存为草稿，由你在公众号后台发布。",
      },
    ],
    publish: {
      platform: "微信公众号",
      mode: "assisted",
      modeLabel: "辅助发布",
      capability:
        "有官方草稿 API（需 AppID/AppSecret、服务器端调用与 IP 白名单）；桌面插件走本地 HTML 预览复制，官方 API 仅建议由外部工具创建草稿。",
      editorUrl: "https://mp.weixin.qq.com/",
      action: "preview-open",
      actionLabel: "保存发布包并打开 HTML 预览",
      confirmText:
        "我了解公众号正文图片需在后台重新上传（JPG/PNG 单张 <1MB），插件只生成本地 HTML 预览与发布包，不会自动登录或发布公众号。",
      steps: [
        "点击一键发布准备：保存 HTML + shots/ 发布包并用浏览器打开本地预览。",
        "在预览页全选复制排版内容，再打开公众号后台新建图文并粘贴。",
        "上传正文图片（需 <1MB；可先用任意压缩工具压缩 shots/ 中的截图），并设置封面与摘要。",
        "在公众号后台检查预览后手动保存草稿或发布；如需 API 建草稿，请使用外部官方 API 工具。",
      ],
      openLabel: "打开公众号后台",
      openEditorAfter: false,
    },
  },
  {
    id: "zhihu",
    name: "知乎文章生成",
    desc: "生成知乎 Markdown 并一键复制到专栏编辑器",
    icon: "export",
    outputKind: "article",
    formatLabel: "知乎 Markdown",
    fileSuffix: ".zhihu.md",
    highlights: [
      "适配知乎专栏的图文 Markdown",
      "一键复制正文并打开专栏编辑器",
      "自动保存发布包与截图",
      "不保存 Cookie / 不自动发布",
    ],
    notes: [
      "生成适合知乎专栏的图文 Markdown，并复制截图到 shots/。",
      "知乎没有官方文章发布 API：一键动作只复制正文并打开专栏编辑器，图片与发布需手动完成。",
      "插件不保存 Cookie、不自动登录或发布。",
    ],
    faq: [
      {
        q: "知乎支持一键发布吗？",
        a: "知乎没有官方写作 API。插件会复制 Markdown 并打开专栏编辑器，你只需粘贴、上传截图与填写标题/话题后手动发布。",
      },
    ],
    publish: {
      platform: "知乎",
      mode: "assisted",
      modeLabel: "辅助发布",
      capability: "无官方公开写入 API；辅助复制正文并打开专栏编辑器，用户手动上传图片与发布。",
      editorUrl: "https://zhuanlan.zhihu.com/write",
      action: "clipboard-open",
      actionLabel: "复制正文并打开知乎专栏编辑器",
      confirmText:
        "我了解知乎没有公开写作 API：插件只会复制 Markdown 并打开专栏编辑器，图片上传与发布由我手动完成。",
      steps: [
        "点击一键发布准备：自动保存发布包、复制 Markdown 并打开知乎专栏编辑器。",
        "在页面完成登录（如尚未登录）。",
        "粘贴正文，补充标题与话题，并从 shots/ 上传截图。",
        "检查排版后手动发布。",
      ],
      openLabel: "打开知乎专栏编辑器",
      openEditorAfter: true,
    },
  },
  {
    id: "juejin",
    name: "掘金文章生成",
    desc: "生成掘金 Markdown 并一键复制到掘金编辑器",
    icon: "export",
    outputKind: "article",
    formatLabel: "掘金 Markdown",
    fileSuffix: ".juejin.md",
    highlights: [
      "Markdown 优先，适配掘金编辑器",
      "一键复制正文并打开草稿编辑器",
      "自动保存发布包与截图",
      "不保存 Cookie / 不自动发布",
    ],
    notes: [
      "生成适合掘金的 Markdown 文章，并复制截图到 shots/。",
      "掘金无官方公开写入 API：一键动作只复制正文并打开草稿编辑器，图片需手动上传。",
      "插件不保存 Cookie、不自动登录或发布。",
    ],
    faq: [
      {
        q: "掘金文章如何带上截图？",
        a: "发布包中的 shots/ 文件夹保存了全部步骤截图；在掘金编辑器中按步骤上传或拖入即可。",
      },
    ],
    publish: {
      platform: "掘金",
      mode: "assisted",
      modeLabel: "辅助发布",
      capability: "无官方公开写入 API；辅助复制正文并打开草稿编辑器，用户手动上传图片与发布。",
      editorUrl: "https://juejin.cn/editor/drafts/new",
      action: "clipboard-open",
      actionLabel: "复制正文并打开掘金编辑器",
      confirmText:
        "我了解掘金没有公开写入 API：插件只会复制 Markdown 并打开掘金编辑器，图片上传与发布由我手动完成。",
      steps: [
        "点击一键发布准备：自动保存发布包、复制 Markdown 并打开掘金编辑器。",
        "在页面完成登录（如尚未登录）。",
        "粘贴正文，填写标题、分类与标签，并从 shots/ 上传截图。",
        "检查后手动点击发布。",
      ],
      openLabel: "打开掘金编辑器",
      openEditorAfter: true,
    },
  },
  {
    id: "pdf",
    name: "PDF 手册导出",
    desc: "导出为分页排版的 PDF 手册",
    icon: "folder",
    outputKind: "pdf",
    formatLabel: "PDF（.pdf）",
    fileSuffix: ".pdf",
    highlights: [
      "复用内置 PDF 导出引擎",
      "标注 / 打码 / 文字合成进截图",
      "自动复制 shots/ 原始截图",
      "无需联网 / 本地生成",
    ],
    usageSteps: [
      "选择要导出的文档，确认文档标题与步数。",
      "点击「导出 PDF 到默认目录」或「选择文件夹…」选择导出位置。",
      "完成后点击「在文件夹中显示」定位 PDF 与 shots/ 截图。",
    ],
    notes: [
      "复用 StepLens 内置 PDF 导出，把标注、打码与文字合成进截图。",
      "截图会同时复制到导出目录的 shots/ 文件夹，便于后续二次排版。",
    ],
    faq: [
      {
        q: "PDF 与编辑器里看到的样式一致吗？",
        a: "PDF 会使用与导出 HTML/Word 相同的步骤内容，并把当前标注、打码与文字合成到截图中。",
      },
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
    highlights: [
      "封面 + 每步一页 + 总结页",
      "标准 Markdown（--- 分页）",
      "截图引用 shots/ 文件夹",
      "可用于 Marp / Slidev / 飞书文档",
    ],
    usageSteps: [
      "选择文档并检查生成的幻灯片大纲预览。",
      "点击「复制大纲 Markdown」或「保存到默认目录」。",
      "粘贴到 Marp、Slidev、飞书文档等演示工具中。",
    ],
    notes: [
      "生成按幻灯片分页的 Markdown 大纲（--- 分隔），可直接用于 Marp、Slidev、飞书文档等。",
      "包含封面、每步一张幻灯片与总结页，截图引用同目录 shots/ 文件夹。",
    ],
    faq: [
      {
        q: "生成的截图能在演示工具里显示吗？",
        a: "Markdown 引用了 shots/ 文件夹中的截图，请保持大纲文件与 shots/ 在同级目录，或复制到演示工具对应的资源目录。",
      },
    ],
  },
];

export const PLUGIN_STORAGE_KEY = "steplens.plugins.enabled";
export const DEFAULT_PLUGIN_IDS = ["csdn", "wechat"];

export function findPlugin(id: string): PluginDef | undefined {
  return PRESET_PLUGINS.find((p) => p.id === id);
}

export function defaultPlugins(): PluginDef[] {
  return DEFAULT_PLUGIN_IDS.map((id) => findPlugin(id)).filter((p): p is PluginDef => !!p);
}

/// 将插件 id 列表解析为插件定义；空数组表示用户主动移除了全部插件。
export function resolvePlugins(ids: string[] | null | undefined): PluginDef[] {
  if (!Array.isArray(ids)) return defaultPlugins();
  return ids
    .map((id) => findPlugin(String(id)))
    .filter((p): p is PluginDef => !!p);
}

/// 旧版本把插件启用列表存在 WebView localStorage；仅在数据目录尚无 plugins.json 时迁移。
export function loadLegacyEnabledPlugins(): PluginDef[] {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(PLUGIN_STORAGE_KEY) : null;
    if (raw) {
      const ids = JSON.parse(raw);
      if (Array.isArray(ids)) return resolvePlugins(ids);
    }
  } catch {
    /* 忽略损坏的本地配置 */
  }
  return defaultPlugins();
}
