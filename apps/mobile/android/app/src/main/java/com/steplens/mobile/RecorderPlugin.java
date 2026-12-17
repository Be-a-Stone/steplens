package com.steplens.mobile;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.util.List;

/**
 * Android 录制桥：申请 MediaProjection 屏幕采集权限、控制录制会话，
 * 并把无障碍服务收集的点击步骤与截图返回给前端编辑器。
 */
@CapacitorPlugin(name = "RecorderBridge")
public class RecorderPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        JSObject ret = new JSObject();
        if (!isAccessibilityEnabled()) {
            ret.put("status", "error");
            ret.put("message", "请先在「设置 → 权限设置」开启无障碍服务，再开始录制");
            call.resolve(ret);
            return;
        }
        if (RecordingStore.isActive()) {
            ret.put("status", "started");
            call.resolve(ret);
            return;
        }
        try {
            MediaProjectionManager manager =
                    (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            Intent intent = manager.createScreenCaptureIntent();
            startActivityForResult(call, intent, "handleProjectionResult");
        } catch (Exception e) {
            ret.put("status", "error");
            ret.put("message", "无法请求屏幕录制权限：" + e.getMessage());
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void handleProjectionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            ret.put("status", "cancelled");
            ret.put("message", "已取消屏幕录制授权");
            call.resolve(ret);
            return;
        }
        RecordingStore.start();
        Context ctx = getContext();
        Intent svc = new Intent(ctx, ScreenCaptureService.class);
        svc.setAction(ScreenCaptureService.ACTION_START);
        svc.putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode());
        svc.putExtra(ScreenCaptureService.EXTRA_DATA, result.getData());
        try {
            ContextCompat.startForegroundService(ctx, svc);
            ret.put("status", "started");
        } catch (Exception e) {
            RecordingStore.stop();
            ret.put("status", "error");
            ret.put("message", "无法启动屏幕采集服务：" + e.getMessage());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        RecordingStore.stop();
        try {
            Context ctx = getContext();
            ctx.stopService(new Intent(ctx, ScreenCaptureService.class));
        } catch (Exception ignored) {
            // 服务可能尚未启动
        }
        call.resolve(stateObject());
    }

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(stateObject());
    }

    private JSObject stateObject() {
        JSObject ret = new JSObject();
        ret.put("active", RecordingStore.isActive());
        ret.put("ended", RecordingStore.hasEnded());
        ret.put("elapsedMs", RecordingStore.elapsedMs());
        ret.put("steps", RecordingStore.count());
        return ret;
    }

    @PluginMethod
    public void consume(PluginCall call) {
        JSArray arr = new JSArray();
        Context ctx = getContext();
        File dir = RecordingStore.shotsDir(ctx);
        List<RecordingStore.Item> list = RecordingStore.snapshot();
        for (RecordingStore.Item item : list) {
            JSObject o = new JSObject();
            o.put("id", item.id);
            o.put("kind", item.kind);
            o.put("title", item.title);
            o.put("description", item.description);
            o.put("label", item.label);
            o.put("packageName", item.packageName);
            o.put("appLabel", item.appLabel);
            o.put("timeMs", item.timeMs);
            o.put("screenW", item.screenW);
            o.put("screenH", item.screenH);
            if (item.shotFile != null && new File(dir, item.shotFile).isFile()) {
                o.put("shotFile", item.shotFile);
            }
            if (item.bounds != null && item.bounds.length == 4) {
                JSArray bounds = new JSArray();
                bounds.put(item.bounds[0]);
                bounds.put(item.bounds[1]);
                bounds.put(item.bounds[2]);
                bounds.put(item.bounds[3]);
                o.put("bounds", bounds);
            }
            arr.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("steps", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void readShot(PluginCall call) {
        String file = call.getString("file", "");
        JSObject ret = new JSObject();
        if (file == null || file.isEmpty() || file.contains("/") || file.contains("\\") || file.contains("..")) {
            call.resolve(ret);
            return;
        }
        File f = new File(RecordingStore.shotsDir(getContext()), file);
        if (!f.isFile()) {
            call.resolve(ret);
            return;
        }
        try {
            byte[] bytes = readAllBytes(f);
            String b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
            ret.put("dataUrl", "data:image/jpeg;base64," + b64);
        } catch (Exception ignored) {
            // 读取失败时返回空，前端回退占位图
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void moveToBack(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            activity.moveTaskToBack(true);
            call.resolve();
        });
    }

    private boolean isAccessibilityEnabled() {
        Context ctx = getContext().getApplicationContext();
        try {
            String raw = Settings.Secure.getString(
                    ctx.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            return raw != null && raw.contains(ctx.getPackageName() + "/");
        } catch (Exception e) {
            return false;
        }
    }

    private static byte[] readAllBytes(File file) throws Exception {
        try (FileInputStream in = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }
}
