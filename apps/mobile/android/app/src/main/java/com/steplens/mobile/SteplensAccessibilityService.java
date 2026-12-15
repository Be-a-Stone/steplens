package com.steplens.mobile;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;

/** 最小无障碍服务：仅声明服务以便系统授权与状态检测，不做额外采集。 */
public class SteplensAccessibilityService extends AccessibilityService {
    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // 占位：后续用于读取控件节点以生成步骤引导。
    }

    @Override
    public void onInterrupt() {
        // no-op
    }
}
