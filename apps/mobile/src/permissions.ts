import { Capacitor, registerPlugin } from "@capacitor/core";
import type { IconName } from "./components/Icon";

export type PermissionKey = "accessibility" | "overlay";
export type PermissionState = "granted" | "denied" | "unavailable";

export type PermissionItem = { status: PermissionState; reason: string };
export type PermissionReport = {
  native: boolean;
  platform: string;
  items: Record<PermissionKey, PermissionItem>;
};

type NativePlugin = {
  checkAll(): Promise<{
    native: boolean;
    platform: string;
    items: Record<PermissionKey, PermissionItem>;
  }>;
  openSettings(options: { key: string }): Promise<void>;
  openUrl(options: { url: string }): Promise<void>;
};

export const PERMISSION_TUTORIAL_BASE = "https://lyq.homes/docs.html#android-permissions";

export function permissionTutorialUrl(_key: PermissionKey): string {
  return PERMISSION_TUTORIAL_BASE;
}

const PermissionBridge = registerPlugin<NativePlugin>("PermissionBridge");

export type PermissionNeed = "required" | "optional";

export const PERMISSION_META: {
  key: PermissionKey;
  label: string;
  short: string;
  desc: string;
  icon: IconName;
  need: PermissionNeed;
  steps: string[];
}[] = [
  {
    key: "accessibility",
    label: "无障碍服务",
    short: "录制必需 · 读取点击控件",
    desc: "录制点击 / 长按步骤、控件文字与屏幕位置所必需；未开启时无法开始录制。",
    icon: "cursor",
    need: "required",
    steps: [
      "点击下方「去开启」，跳转到系统「无障碍」设置",
      "在「已下载的应用 / 已安装的服务」中找到「StepLens 操作采集」",
      "打开开关并确认授权，返回后状态会自动刷新",
    ],
  },
  {
    key: "overlay",
    label: "悬浮窗",
    short: "可选 · 当前版本未使用",
    desc: "用于把控件显示在其他应用上层（例如预留的悬浮控制条）；当前版本录制期间通过系统前台服务通知控制，不开启悬浮窗也能正常录制。",
    icon: "app",
    need: "optional",
    steps: [
      "点击下方「去开启」，跳转到「显示在其他应用上层」页面",
      "找到 StepLens 并打开开关",
      "返回本页，状态会自动更新",
    ],
  },
];

export const NEED_LABEL: Record<PermissionNeed, string> = {
  required: "录制必需",
  optional: "可选",
};

const WEB_REPORT: PermissionReport = {
  native: false,
  platform: "web",
  items: {
    accessibility: { status: "unavailable", reason: "Web 预览环境无法获取无障碍服务状态（需在 Android App 中查看）" },
    overlay: { status: "unavailable", reason: "Web 预览环境无法获取悬浮窗权限状态（需在 Android App 中查看）" },
  },
};

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

export async function checkPermissions(): Promise<PermissionReport> {
  if (!isNative()) return WEB_REPORT;
  try {
    const res = await PermissionBridge.checkAll();
    return {
      native: !!res.native,
      platform: res.platform || "android",
      items: res.items,
    };
  } catch (e) {
    return {
      native: false,
      platform: "unknown",
      items: {
        accessibility: { status: "unavailable", reason: `无法调用原生权限桥：${e}` },
        overlay: { status: "unavailable", reason: `无法调用原生权限桥：${e}` },
      },
    };
  }
}

export async function openPermissionSettings(key: PermissionKey): Promise<void> {
  if (!isNative()) {
    throw new Error("Web 预览环境不支持跳转系统设置，请在 Android App 中操作");
  }
  await PermissionBridge.openSettings({ key });
}

/// 用系统浏览器打开官网产品文档中的 Android 权限与后台录制说明。
export async function openPermissionTutorial(key: PermissionKey): Promise<void> {
  const url = permissionTutorialUrl(key);
  if (!isNative()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await PermissionBridge.openUrl({ url });
}

export const STATUS_LABEL: Record<PermissionState, string> = {
  granted: "已开启",
  denied: "未开启",
  unavailable: "不可用",
};
