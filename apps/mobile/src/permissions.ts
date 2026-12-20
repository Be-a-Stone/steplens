import { Capacitor, registerPlugin } from "@capacitor/core";
import type { IconName } from "./components/Icon";

export type PermissionKey = "accessibility" | "shizuku" | "root" | "overlay";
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
};

const PermissionBridge = registerPlugin<NativePlugin>("PermissionBridge");

export type PermissionNeed = "required" | "optional" | "not_required";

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
    key: "shizuku",
    label: "Shizuku 权限",
    short: "当前不需要 · 可选预留能力",
    desc: "当前版本仅检测 Shizuku 授权状态，不会通过 Shizuku 执行录屏、输入或系统操作；未安装或未授权不影响录制、编辑、导出与分享，仅为后续高级能力预留。",
    icon: "sparkles",
    need: "not_required",
    steps: [
      "无需操作：不安装或不授权 Shizuku 也能正常使用全部当前功能",
      "Shizuku 可在非 Root 设备上通过 ADB / 无线调试启动，但这不是 StepLens 当前所需",
      "如已安装，本页仅展示检测状态，不会申请其特权接口",
    ],
  },
  {
    key: "root",
    label: "Root 权限",
    short: "当前不需要 · 未使用 su",
    desc: "当前版本不调用 su，也未实现依赖 Root 的功能；是否 Root 不影响录制、编辑、导出与分享。",
    icon: "shield",
    need: "not_required",
    steps: [
      "无需操作：未 Root 设备可正常使用全部当前功能",
      "已 Root 设备也无需为 StepLens 授予 su 权限",
      "本页仅执行 su 检测用于展示状态，不会借此修改系统",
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
  not_required: "当前不需要",
};

const WEB_REPORT: PermissionReport = {
  native: false,
  platform: "web",
  items: {
    accessibility: { status: "unavailable", reason: "Web 预览环境无法获取无障碍服务状态（需在 Android App 中查看）" },
    shizuku: { status: "unavailable", reason: "Web 预览环境无法检测 Shizuku（需在 Android App 中查看）" },
    root: { status: "unavailable", reason: "Web 预览环境无法执行 su 检测（需在 Android App 中查看）" },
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
        shizuku: { status: "unavailable", reason: `无法调用原生权限桥：${e}` },
        root: { status: "unavailable", reason: `无法调用原生权限桥：${e}` },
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

export const STATUS_LABEL: Record<PermissionState, string> = {
  granted: "已开启",
  denied: "未开启",
  unavailable: "不可用",
};
