import { Capacitor, registerPlugin } from "@capacitor/core";
import type { Document } from "./api";

export type ShareTarget = "wechat" | "qq" | "system";
export type ShareStatus =
  | "shared"
  | "started"
  | "copied"
  | "cancelled"
  | "not_installed"
  | "unsupported"
  | "failed";

export type ShareResult = {
  status: ShareStatus;
  message?: string;
  target?: ShareTarget;
};

export const SHARE_TARGET_LABEL: Record<ShareTarget, string> = {
  wechat: "微信",
  qq: "QQ",
  system: "系统分享",
};

type NativeSharePlugin = {
  share(options: { target: ShareTarget; title: string; text: string }): Promise<ShareResult>;
};

const ShareBridge = registerPlugin<NativeSharePlugin>("ShareBridge");

const MAX_SHARE_TEXT = 6000;

/** 将当前文档内容整理为可发送的纯文本（与桌面端导出内容一致，默认跳过隐藏步骤）。 */
export function buildShareText(doc: Document): string {
  const lines: string[] = [];
  lines.push(doc.title?.trim() || "未命名文档");
  if (doc.capture?.appName) lines.push(`应用：${doc.capture.appName}`);
  const visible = doc.steps.filter((s) => !s.hidden);
  lines.push(`共 ${visible.length} 步`);
  if (visible.length === 0) {
    lines.push("", "（暂无步骤）");
  }
  visible.forEach((step, index) => {
    lines.push("");
    lines.push(`${index + 1}. ${step.title || `步骤 ${index + 1}`}`);
    if (step.description) lines.push(step.description);
    if (step.key) lines.push(`快捷键：${step.key}`);
    for (const annotation of step.textAnnotations ?? []) {
      if (annotation.text.trim()) lines.push(`标注：${annotation.text.trim()}`);
    }
  });
  const text = lines.join("\n").trim();
  if (text.length <= MAX_SHARE_TEXT) return text;
  return `${text.slice(0, MAX_SHARE_TEXT).trimEnd()}\n…（内容较长，已截断）`;
}

type WebShareNavigator = Navigator & {
  share?: (data: { title?: string; text?: string }) => Promise<void>;
};

/**
 * 分享当前文档内容：
 * - Android（Capacitor 原生）：调用 ShareBridge 调起微信 / QQ / 系统分享面板；
 * - 浏览器预览：优先 Web Share API，其次复制到剪贴板并给出明确提示。
 */
export async function shareDocument(doc: Document, target: ShareTarget): Promise<ShareResult> {
  const title = doc.title?.trim() || "未命名文档";
  const text = buildShareText(doc);

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await ShareBridge.share({ target, title, text });
      return {
        status: res?.status ?? "failed",
        message: res?.message,
        target: res?.target ?? target,
      };
    } catch (e) {
      return { status: "failed", message: e instanceof Error ? e.message : String(e), target };
    }
  }

  const nav = typeof navigator !== "undefined" ? (navigator as WebShareNavigator) : null;
  if (nav && typeof nav.share === "function") {
    try {
      await nav.share({ title, text });
      return {
        status: "started",
        message:
          target === "system"
            ? "已打开系统分享面板"
            : "已打开系统分享面板，可在其中选择目标应用发送",
        target,
      };
    } catch (e) {
      const err = e as { name?: string; message?: string };
      if (err?.name === "AbortError") return { status: "cancelled", target };
      return { status: "failed", message: err?.message || "系统分享不可用", target };
    }
  }

  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(text);
      return {
        status: "copied",
        message: "当前环境不支持系统分享，已复制文档内容，可粘贴到微信 / QQ 发送",
        target,
      };
    } catch (e) {
      return {
        status: "failed",
        message: e instanceof Error ? e.message : "复制文档内容失败",
        target,
      };
    }
  }

  return {
    status: "unsupported",
    message: "当前环境不支持系统分享，请在 Android App 中使用快速发送",
    target,
  };
}
