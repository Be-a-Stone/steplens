package com.steplens.mobile;

import android.content.Context;
import android.os.SystemClock;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/** 录制会话状态与步骤缓存（进程内单例，无障碍服务与录制插件共享）。 */
final class RecordingStore {
    static final class Item {
        final String id;
        final String kind;
        final String title;
        final String description;
        final String label;
        final String packageName;
        final String appLabel;
        final String shotFile;
        final int[] bounds;
        final int screenW;
        final int screenH;
        final long timeMs;

        Item(
                String id,
                String kind,
                String title,
                String description,
                String label,
                String packageName,
                String appLabel,
                String shotFile,
                int[] bounds,
                int screenW,
                int screenH,
                long timeMs) {
            this.id = id;
            this.kind = kind;
            this.title = title;
            this.description = description;
            this.label = label;
            this.packageName = packageName;
            this.appLabel = appLabel;
            this.shotFile = shotFile;
            this.bounds = bounds;
            this.screenW = screenW;
            this.screenH = screenH;
            this.timeMs = timeMs;
        }
    }

    private static final List<Item> STEPS = new ArrayList<>();
    private static boolean active;
    private static boolean ended;
    private static long startedAt;
    private static long durationMs;

    private RecordingStore() {}

    static synchronized void start() {
        STEPS.clear();
        active = true;
        ended = false;
        durationMs = 0;
        startedAt = SystemClock.elapsedRealtime();
    }

    static synchronized void stop() {
        if (active) {
            durationMs = Math.max(0, SystemClock.elapsedRealtime() - startedAt);
            active = false;
            ended = true;
        }
    }

    static synchronized boolean isActive() {
        return active;
    }

    static synchronized boolean hasEnded() {
        return ended;
    }

    static synchronized long elapsedMs() {
        if (active) return Math.max(0, SystemClock.elapsedRealtime() - startedAt);
        return durationMs;
    }

    static synchronized int count() {
        return STEPS.size();
    }

    static synchronized void add(Item item) {
        if (active) STEPS.add(item);
    }

    static synchronized List<Item> snapshot() {
        return new ArrayList<>(STEPS);
    }

    static File shotsDir(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "recorded-shots");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }
}
