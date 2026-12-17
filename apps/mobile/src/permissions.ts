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

export const PERMISSION_META: {
  key: PermissionKey;
  label: string;
  short: string;
  desc: string;
  icon: IconName;
  steps: string[];
}[] = [
  {
    key: "accessibility",
    label: "无障碍服务",
    short: "读取界面控件",
    desc: "用于读取屏幕上的控件节点，自动识别可点击元素并生成步骤说明与圈选区域。",
    icon: "cursor",
    steps: [
      "点击下方「去开启」，跳转到系统「无障碍」设置",
      "在「已下载的应用 / 已安装的服务」中找到「StepLens 操作采集」",
      "打开开关并确认授权，返回后状态会自动刷新",
    ],
  },
  {
    key: "shizuku",
    label: "Shizuku 权限",
    short: "免 Root 高级能力",
    desc: "通过 Shizuku 以 ADB 权限执行部分系统操作，无需 Root 即可完成录屏与输入辅助。",
    icon: "sparkles",
    steps: [
      "安装 Shizuku（moe.shizuku.privileged.api）并在其中启动服务",
      "点击下方「去开启」向 Shizuku 发起授权请求",
      "在 Shizuku 授权弹窗中选择「允许」，返回后状态会自动刷新",
    ],
  },
  {
    key: "root",
    label: "Root 权限",
    short: "系统级控制",
    desc: "若设备已 Root，可通过 su 执行更高权限的自动操作；未 Root 的设备不影响其余功能。",
    icon: "shield",
    steps: [
      "确认设备已 Root 且 su 可用（如 Magisk / KernelSU）",
      "点击「去开启」后会打开应用详情，随后在 Root 管理器中允许 StepLens",
      "返回本页点击「刷新状态」确认",
    ],
  },
  {
    key: "overlay",
    label: "悬浮窗",
    short: "显示在其他应用上层",
    desc: "在录制 / 自动执行时显示悬浮控制条，便于随时停止或查看进度。",
    icon: "app",
    steps: [
      "点击下方「去开启」，跳转到「显示在其他应用上层」页面",
      "找到 StepLens 并打开开关",
      "返回本页，状态会自动更新",
    ],
  },
];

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
