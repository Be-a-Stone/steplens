package com.steplens.mobile;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.view.accessibility.AccessibilityManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

/**
 * 真实的 Android 权限状态检测与设置跳转。
 * 状态取值：granted（已开启）/ denied（未开启）/ unavailable（未安装或不可用）。
 */
@CapacitorPlugin(name = "PermissionBridge")
public class PermissionPlugin extends Plugin {

    @PluginMethod
    public void checkAll(PluginCall call) {
        final Context ctx = getContext().getApplicationContext();
        new Thread(() -> {
            JSObject ret = new JSObject();
            ret.put("native", true);
            ret.put("platform", "android");

            JSObject items = new JSObject();
            items.put("accessibility", checkAccessibility(ctx));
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
    public void openUrl(PluginCall call) {
        final String url = call.getString("url", "");
        if (url == null || !url.startsWith("https://lyq.homes/docs.html")) {
            call.reject("不支持打开的链接");
            return;
        }
        final Context ctx = getContext().getApplicationContext();
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject("无法打开浏览器：" + e.getMessage());
            }
        });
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
