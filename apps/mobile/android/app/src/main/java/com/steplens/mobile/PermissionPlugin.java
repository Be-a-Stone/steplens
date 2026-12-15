package com.steplens.mobile;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.accessibility.AccessibilityManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * 真实的 Android 权限状态检测与设置跳转。
 * 状态取值：granted（已开启）/ denied（未开启）/ unavailable（未安装或不可用）。
 */
@CapacitorPlugin(name = "PermissionBridge")
public class PermissionPlugin extends Plugin {

    private static final String SHIZUKU_PACKAGE = "moe.shizuku.privileged.api";

    @PluginMethod
    public void checkAll(PluginCall call) {
        final Context ctx = getContext().getApplicationContext();
        new Thread(() -> {
            JSObject ret = new JSObject();
            ret.put("native", true);
            ret.put("platform", "android");

            JSObject items = new JSObject();
            items.put("accessibility", checkAccessibility(ctx));
            items.put("shizuku", checkShizuku(ctx));
            items.put("root", checkRoot());
            items.put("overlay", checkOverlay(ctx));
            ret.put("items", items);
            call.resolve(ret);
        }).start();
    }

    private JSObject item(String status, String reason) {
        JSObject o = new JSObject();
        o.put("status", status);
        o.put("reason", reason == null ? "" : reason);
        return o;
    }

    private JSObject checkAccessibility(Context ctx) {
        try {
            AccessibilityManager am =
                    (AccessibilityManager) ctx.getSystemService(Context.ACCESSIBILITY_SERVICE);
            if (am != null) {
                List<AccessibilityServiceInfo> enabled =
                        am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK);
                if (enabled != null) {
                    for (AccessibilityServiceInfo info : enabled) {
                        String id = info.getId();
                        if (id != null && id.startsWith(ctx.getPackageName() + "/")) {
                            return item("granted", "服务已在系统中启用");
                        }
                    }
                }
            }
            String raw = Settings.Secure.getString(ctx.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            if (raw != null && raw.contains(ctx.getPackageName() + "/")) {
                return item("granted", "服务已在系统中启用");
            }
            return item("denied", "请前往系统「无障碍」开启「StepLens 操作采集」服务");
        } catch (Exception e) {
            return item("unavailable", "无法读取无障碍状态：" + e.getMessage());
        }
    }

    private JSObject checkShizuku(Context ctx) {
        boolean installed;
        try {
            PackageInfo pi;
            if (Build.VERSION.SDK_INT >= 33) {
                pi = ctx.getPackageManager().getPackageInfo(SHIZUKU_PACKAGE,
                        android.content.pm.PackageManager.PackageInfoFlags.of(0));
            } else {
                @SuppressWarnings("deprecation")
                PackageInfo legacy = ctx.getPackageManager().getPackageInfo(SHIZUKU_PACKAGE, 0);
                pi = legacy;
            }
            installed = pi != null;
        } catch (Exception e) {
            installed = false;
        }
        if (!installed) {
            return item("unavailable", "未安装 Shizuku（moe.shizuku.privileged.api）");
        }
        // Shizuku 服务端注册为系统服务 "shizuku"；通过反射查询是否存在。
        try {
            Class<?> sm = Class.forName("android.os.ServiceManager");
            Object binder = sm.getMethod("getService", String.class).invoke(null, "shizuku");
            if (binder != null) {
                return item("granted", "Shizuku 服务运行中");
            }
            return item("denied", "已安装 Shizuku，但服务未运行或未授权，请打开 Shizuku 启动服务");
        } catch (Throwable t) {
            return item("denied", "已安装 Shizuku，无法确认服务状态，请打开 Shizuku 查看并授权");
        }
    }

    private JSObject checkRoot() {
        String[] paths = {
            "/system/bin/su", "/system/xbin/su", "/sbin/su", "/su/bin/su",
            "/system/sbin/su", "/vendor/bin/su", "/data/adb/ksu/bin/su", "/data/adb/magisk/su"
        };
        boolean found = false;
        for (String p : paths) {
            if (new File(p).exists()) {
                found = true;
                break;
            }
        }
        if (!found) {
            return item("unavailable", "未检测到 su 可执行文件（设备未 Root）");
        }
        Process proc = null;
        try {
            proc = Runtime.getRuntime().exec(new String[]{"su", "-c", "id"});
            boolean finished;
            if (Build.VERSION.SDK_INT >= 26) {
                finished = proc.waitFor(1800, TimeUnit.MILLISECONDS);
            } else {
                Thread.sleep(1800);
                finished = true;
            }
            if (!finished) {
                proc.destroy();
                return item("denied", "su 执行超时（可能弹出了授权请求且未允许）");
            }
            StringBuilder out = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                    new InputStreamReader(proc.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) out.append(line).append('\n');
            }
            String text = out.toString();
            if (proc.exitValue() == 0 && text.contains("uid=0")) {
                return item("granted", "su 可用，已获得 root 权限");
            }
            return item("denied", "su 存在但授权失败或被拒绝");
        } catch (Exception e) {
            return item("denied", "su 存在但执行失败：" + e.getMessage());
        } finally {
            if (proc != null) proc.destroy();
        }
    }

    private JSObject checkOverlay(Context ctx) {
        try {
            boolean ok = Settings.canDrawOverlays(ctx);
            if (ok) return item("granted", "已允许显示在其他应用上层");
            return item("denied", "请在「显示在其他应用上层」中允许 StepLens");
        } catch (Exception e) {
            return item("unavailable", "无法读取悬浮窗权限状态：" + e.getMessage());
        }
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        final String key = call.getString("key", "");
        final Context ctx = getContext().getApplicationContext();
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent;
                if ("accessibility".equals(key)) {
                    intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                } else if ("overlay".equals(key)) {
                    intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:" + ctx.getPackageName()));
                } else if ("root".equals(key)) {
                    // Root 无系统设置页：打开应用详情，提示用户授予 su
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + ctx.getPackageName()));
                } else if ("shizuku".equals(key)) {
                    Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(SHIZUKU_PACKAGE);
                    if (launch == null) {
                        intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.parse("package:" + ctx.getPackageName()));
                    } else {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(launch);
                        call.resolve();
                        return;
                    }
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + ctx.getPackageName()));
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject("无法打开设置：" + e.getMessage());
            }
        });
    }
}
