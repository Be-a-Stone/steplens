package com.steplens.mobile;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private int insetTop;
    private int insetBottom;
    private boolean insetsReady;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PermissionPlugin.class);
        registerPlugin(SharePlugin.class);
        registerPlugin(SystemUiPlugin.class);
        registerPlugin(RecorderPlugin.class);
        super.onCreate(savedInstanceState);
        setupSafeAreaInsets();
    }

    /**
     * Android 15（targetSdk 35）强制 edge-to-edge，WebView 会绘制到状态栏与导航栏下方。
     * 这里把系统栏高度换算成 CSS 像素写入 --sai-top / --sai-bottom，
     * 由页面样式中的 --safe-top / --safe-bottom 统一消费。
     */
    private void setupSafeAreaInsets() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;

        Bridge bridge = getBridge();
        if (bridge == null) return;
        WebView webView = bridge.getWebView();
        if (webView == null) return;

        float density = getResources().getDisplayMetrics().density;
        View root = findViewById(android.R.id.content);
        if (root != null) {
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                insetTop = Math.round(bars.top / density);
                insetBottom = Math.round(bars.bottom / density);
                insetsReady = true;
                applySafeAreaInsets(webView);
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(root);
        }

        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                applySafeAreaInsets(view);
            }
        });
        webView.postDelayed(() -> applySafeAreaInsets(webView), 350);
    }

    private void applySafeAreaInsets(WebView webView) {
        if (webView == null || !insetsReady) return;
        String js =
            "(() => { const r = document.documentElement; if (!r) return; " +
            "r.style.setProperty('--sai-top', '" + insetTop + "px'); " +
            "r.style.setProperty('--sai-bottom', '" + insetBottom + "px'); })();";
        webView.evaluateJavascript(js, null);
    }
}
