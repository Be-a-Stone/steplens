package com.steplens.mobile;

import android.accessibilityservice.AccessibilityService;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.io.File;
import java.util.ArrayDeque;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 录制期间监听可点击控件的点击 / 长按事件：
 * 记录控件文字与屏幕位置，并请求 ScreenCaptureService 截取操作后的画面生成步骤。
 */
public class SteplensAccessibilityService extends AccessibilityService {
    private static final AtomicInteger SEQ = new AtomicInteger(0);
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || !RecordingStore.isActive()) return;
        int type = event.getEventType();
        boolean click = type == AccessibilityEvent.TYPE_VIEW_CLICKED;
        boolean longClick = type == AccessibilityEvent.TYPE_VIEW_LONG_CLICKED;
        if (!click && !longClick) return;

        CharSequence pkgCs = event.getPackageName();
        if (pkgCs == null) return;
        String pkg = pkgCs.toString();
        if (pkg.equals(getPackageName()) || "com.android.systemui".equals(pkg)) return;

        AccessibilityNodeInfo node = null;
        try {
            node = event.getSource();
        } catch (Throwable ignored) {
            // 部分系统控件不提供节点
        }
        Rect bounds = new Rect();
        String label = "";
        String role = "控件";
        if (node != null) {
            try {
                node.getBoundsInScreen(bounds);
                label = extractLabel(node);
                if (label.isEmpty()) {
                    AccessibilityNodeInfo parent = node.getParent();
                    int depth = 0;
                    while (label.isEmpty() && parent != null && depth++ < 3) {
                        label = extractLabel(parent);
                        parent = parent.getParent();
                    }
                }
                CharSequence cn = node.getClassName();
                role = roleForClass(cn == null ? "" : cn.toString());
            } catch (Throwable ignored) {
                // ignore
            }
        }
        // 部分应用（如系统设置）的点击事件不提供 source 节点，补充从事件文本与窗口树中查找
        if (label.isEmpty()) {
            try {
                for (CharSequence t : event.getText()) {
                    if (t != null && !t.toString().trim().isEmpty()) {
                        label = t.toString().trim();
                        break;
                    }
                }
            } catch (Throwable ignored) {
                // ignore
            }
        }
        if (label.isEmpty() || bounds.width() <= 0 || bounds.height() <= 0) {
            AccessibilityNodeInfo root = null;
            try {
                root = getRootInActiveWindow();
            } catch (Throwable ignored) {
                // ignore
            }
            if (root != null && bounds.width() > 0 && bounds.height() > 0) {
                String found = findTextOverlapping(root, bounds);
                if (!found.isEmpty()) label = found;
            }
            if (root != null && label.isEmpty()) {
                AccessibilityNodeInfo pressed = findPressedNode(root, 0);
                if (pressed != null) {
                    label = extractLabel(pressed);
                    Rect pb = new Rect();
                    pressed.getBoundsInScreen(pb);
                    if (pb.width() > 0 && pb.height() > 0) bounds.set(pb);
                }
            }
            if (root != null && bounds.width() <= 0 && !label.isEmpty()) {
                Rect foundBounds = findBoundsByText(root, label);
                if (foundBounds != null) bounds.set(foundBounds);
            }
        }
        if (role.isEmpty()) role = "控件";
        label = cleanLabel(label);
        String action = longClick ? "长按" : "点击";
        String title = label.isEmpty() ? action + role : action + "「" + label + "」";
        String description = title + "。";

        int screenW;
        int screenH;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            Rect full = wm.getMaximumWindowMetrics().getBounds();
            screenW = full.width();
            screenH = full.height();
        } else {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            screenW = dm.widthPixels;
            screenH = dm.heightPixels;
        }
        if (screenW <= 0 || screenH <= 0 || bounds.width() <= 0 || bounds.height() <= 0) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            if (screenW <= 0) screenW = dm.widthPixels;
            if (screenH <= 0) screenH = dm.heightPixels;
        }

        String id = "rec-" + System.currentTimeMillis() + "-" + SEQ.incrementAndGet();
        String shotFile = id + ".jpg";
        File shot = new File(RecordingStore.shotsDir(this), shotFile);
        int[] b = {bounds.left, bounds.top, bounds.right, bounds.bottom};
        String appLabel = appLabelFor(pkg);
        RecordingStore.Item item = new RecordingStore.Item(
                id,
                longClick ? "long_click" : "click",
                title,
                description,
                label,
                pkg,
                appLabel,
                shotFile,
                b,
                screenW,
                screenH,
                RecordingStore.elapsedMs()
        );
        RecordingStore.add(item);

        // 立即请求截取当前画面（尽量保留点击瞬间的页面，便于对照控件圈选位置）
        mainHandler.post(() -> ScreenCaptureService.requestCapture(shot, (ok, file) -> {
            if (!ok && file != null && file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }));
    }

    /** 根据控件文本在窗口树中反查屏幕区域（Android 15 部分点击事件不携带 source 节点）。 */
    private Rect findBoundsByText(AccessibilityNodeInfo root, String label) {
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        Rect r = new Rect();
        while (!queue.isEmpty() && visited < 150) {
            AccessibilityNodeInfo n = queue.poll();
            if (n == null) continue;
            visited++;
            try {
                String text = firstText(n.getText(), n.getContentDescription());
                if (!text.isEmpty() && (text.equals(label) || text.contains(label) || label.contains(text))) {
                    n.getBoundsInScreen(r);
                    if (r.width() > 0 && r.height() > 0) return new Rect(r);
                }
                int count = n.getChildCount();
                for (int i = 0; i < Math.min(count, 12); i++) {
                    AccessibilityNodeInfo child = n.getChild(i);
                    if (child != null) queue.add(child);
                }
            } catch (Throwable ignored) {
                // ignore
            }
        }
        return null;
    }

    /** 读取控件自身文本/描述；若可点击节点只是容器，再向下查找子节点文本（如列表项）。 */
    private String extractLabel(AccessibilityNodeInfo node) {
        if (node == null) return "";
        String direct = firstText(node.getText(), node.getContentDescription());
        if (!direct.isEmpty()) return direct;
        int childCount = node.getChildCount();
        for (int i = 0; i < Math.min(childCount, 8); i++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
                if (child == null) continue;
                String text = firstText(child.getText(), child.getContentDescription());
                if (!text.isEmpty()) return text;
                int grandCount = child.getChildCount();
                for (int j = 0; j < Math.min(grandCount, 6); j++) {
                    AccessibilityNodeInfo grand = null;
                    try {
                        grand = child.getChild(j);
                        if (grand == null) continue;
                        String grandText = firstText(grand.getText(), grand.getContentDescription());
                        if (!grandText.isEmpty()) return grandText;
                    } catch (Throwable ignored) {
                        // ignore
                    } finally {
                        if (grand != null) {
                            try {
                                grand.recycle();
                            } catch (Throwable ignored) {
                                // ignore
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {
                // ignore
            } finally {
                if (child != null) {
                    try {
                        child.recycle();
                    } catch (Throwable ignored) {
                        // ignore
                    }
                }
            }
        }
        return "";
    }

    /** 在窗口树中查找与点击区域相交的第一个非空文本（用于 source 节点缺失或不含文字的情况）。 */
    private String findTextOverlapping(AccessibilityNodeInfo root, Rect target) {
        ArrayDeque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
        queue.add(root);
        int visited = 0;
        Rect r = new Rect();
        while (!queue.isEmpty() && visited < 150) {
            AccessibilityNodeInfo n = queue.poll();
            if (n == null) continue;
            visited++;
            try {
                String text = firstText(n.getText(), n.getContentDescription());
                if (!text.isEmpty()) {
                    n.getBoundsInScreen(r);
                    if (r.width() > 0 && r.height() > 0 && Rect.intersects(r, target)) {
                        return text;
                    }
                }
                int count = n.getChildCount();
                for (int i = 0; i < Math.min(count, 12); i++) {
                    AccessibilityNodeInfo child = n.getChild(i);
                    if (child != null) queue.add(child);
                }
            } catch (Throwable ignored) {
                // ignore
            }
        }
        return "";
    }

    private AccessibilityNodeInfo findPressedNode(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 6) return null;
        try {
            if (node.isSelected() || node.isFocused() || node.isAccessibilityFocused()) return node;
            int count = node.getChildCount();
            for (int i = 0; i < Math.min(count, 12); i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                AccessibilityNodeInfo found = findPressedNode(child, depth + 1);
                if (found != null) return found;
            }
        } catch (Throwable ignored) {
            // ignore
        }
        return null;
    }

    private String firstText(CharSequence a, CharSequence b) {
        if (a != null) {
            String s = a.toString().trim();
            if (!s.isEmpty()) return s;
        }
        if (b != null) {
            String s = b.toString().trim();
            if (!s.isEmpty()) return s;
        }
        return "";
    }

    private String cleanLabel(String raw) {
        if (raw == null) return "";
        String s = raw.replaceAll("\\s+", " ").trim();
        if (s.length() > 24) s = s.substring(0, 24) + "…";
        return s;
    }

    private String roleForClass(String cls) {
        String simple = cls.contains(".") ? cls.substring(cls.lastIndexOf('.') + 1) : cls;
        switch (simple) {
            case "Button":
            case "ImageButton":
            case "MaterialButton":
                return "按钮";
            case "ImageView":
            case "Image":
                return "图片";
            case "EditText":
            case "AutoCompleteTextView":
                return "输入框";
            case "CheckBox":
            case "SwitchCompat":
            case "SwitchMaterial":
            case "Switch":
                return "开关";
            case "RadioButton":
                return "单选项";
            case "TextView":
                return "文本";
            case "Tab":
            case "TabLayout":
                return "标签";
            default:
                return "控件";
        }
    }

    private String appLabelFor(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            return label == null ? "" : label.toString();
        } catch (Exception e) {
            return "";
        }
    }

    @Override
    public void onInterrupt() {
        // no-op
    }
}
