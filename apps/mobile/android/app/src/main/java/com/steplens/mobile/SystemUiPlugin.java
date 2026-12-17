package com.steplens.mobile;

import android.app.Activity;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 同步系统栏图标明暗：页面切换浅色 / 深色主题时调用，
 * 避免浅色背景下白色状态栏图标不可见。
 */
@CapacitorPlugin(name = "SystemUi")
public class SystemUiPlugin extends Plugin {
    @PluginMethod
    public void setAppearance(PluginCall call) {
        Boolean dark = call.getBoolean("dark", true);
        boolean isDark = dark == null || dark;
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                activity.getWindow(),
                activity.getWindow().getDecorView()
            );
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
            call.resolve();
        });
    }
}
