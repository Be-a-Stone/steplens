package com.steplens.mobile;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Android 原生分享桥：
 * - wechat / qq：检测是否安装后直接调起对应应用的文本分享界面；
 * - system：打开系统分享面板（可选择已安装的微信、QQ 等聊天工具）。
 */
@CapacitorPlugin(name = "ShareBridge")
public class SharePlugin extends Plugin {

    private static final String WECHAT_PACKAGE = "com.tencent.mm";
    private static final String QQ_PACKAGE = "com.tencent.mobileqq";

    @PluginMethod
    public void share(PluginCall call) {
        final String target = call.getString("target", "system");
        final String title = call.getString("title", "StepLens 文档");
        final String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.resolve(result("failed", "没有可分享的文档内容", target));
            return;
        }

        final Context ctx = getContext().getApplicationContext();

        if ("wechat".equals(target) || "qq".equals(target)) {
            final boolean isWechat = "wechat".equals(target);
            final String pkg = isWechat ? WECHAT_PACKAGE : QQ_PACKAGE;
            final String appName = isWechat ? "微信" : "QQ";

            if (!isInstalled(ctx, pkg)) {
                call.resolve(result("not_installed",
                        "未检测到" + appName + "，请先安装，或改用系统分享", target));
                return;
            }

            Intent intent = buildSendIntent(title, text);
            intent.setPackage(pkg);
            if (!isWechat) {
                // QQ 不同版本对 ACTION_SEND 的接收 Activity 不一致，优先使用分享中转页。
                Intent qq = buildSendIntent(title, text);
                qq.setComponent(new ComponentName(QQ_PACKAGE,
                        "com.tencent.mobileqq.activity.JumpActivity"));
                if (qq.resolveActivity(ctx.getPackageManager()) != null) {
                    intent = qq;
                }
            }

            if (intent.resolveActivity(ctx.getPackageManager()) == null) {
                call.resolve(result("failed",
                        "已安装" + appName + "，但未找到可用的文本分享入口", target));
                return;
            }

            final Intent launchIntent = intent;
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(launchIntent);
                    call.resolve(result("started",
                            "已调起" + appName + "，请在应用内完成发送", target));
                } catch (Exception e) {
                    call.resolve(result("failed",
                            "无法调起" + appName + "：" + safeMessage(e), target));
                }
            });
            return;
        }

        // 系统分享面板：用户取消时通过 ActivityResult 回调 cancelled。
        Intent send = buildSendIntent(title, text);
        Intent chooser = Intent.createChooser(send, "分享文档到…");
        try {
            startActivityForResult(call, chooser, "handleShareResult");
        } catch (Exception e) {
            call.resolve(result("failed", "无法打开系统分享：" + safeMessage(e), target));
        }
    }

    @ActivityCallback
    private void handleShareResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        final String target = call.getString("target", "system");
        if (result != null && result.getResultCode() == Activity.RESULT_OK) {
            call.resolve(result("shared", "分享完成", target));
        } else {
            call.resolve(result("cancelled", "已取消分享", target));
        }
    }

    private Intent buildSendIntent(String title, String text) {
        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType("text/plain");
        intent.putExtra(Intent.EXTRA_SUBJECT, title);
        intent.putExtra(Intent.EXTRA_TEXT, text);
        return intent;
    }

    private boolean isInstalled(Context ctx, String pkg) {
        try {
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info;
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                info = pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0));
            } else {
                @SuppressWarnings("deprecation")
                PackageInfo legacy = pm.getPackageInfo(pkg, 0);
                info = legacy;
            }
            return info != null;
        } catch (Exception e) {
            return false;
        }
    }

    private JSObject result(String status, String message, String target) {
        JSObject o = new JSObject();
        o.put("status", status);
        if (message != null) o.put("message", message);
        o.put("target", target);
        return o;
    }

    private String safeMessage(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }
}
