package com.steplens.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.DisplayMetrics;
import android.view.WindowManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;

/**
 * 录制期间的屏幕采集前台服务：
 * 通过 MediaProjection + ImageReader 按需截取最新一帧并保存为 JPEG。
 */
public class ScreenCaptureService extends Service {
    static final String ACTION_START = "com.steplens.mobile.action.START_RECORDING";
    static final String ACTION_STOP = "com.steplens.mobile.action.STOP_RECORDING";
    static final String EXTRA_RESULT_CODE = "resultCode";
    static final String EXTRA_DATA = "data";

    private static final String CHANNEL_ID = "steplens_recording";
    private static final int NOTIFICATION_ID = 2101;

    interface CaptureCallback {
        void onResult(boolean ok, File file);
    }

    private static volatile ScreenCaptureService instance;

    private final Object lock = new Object();
    private HandlerThread captureThread;
    private Handler captureHandler;
    private MediaProjection mediaProjection;
    private MediaProjection.Callback projectionCallback;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private int width;
    private int height;
    private PendingCapture pending;
    private Runnable pendingTimeout;

    private static final class PendingCapture {
        final File file;
        final CaptureCallback callback;

        PendingCapture(File file, CaptureCallback callback) {
            this.file = file;
            this.callback = callback;
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        captureThread = new HandlerThread("stepslens-screen-capture");
        captureThread.start();
        captureHandler = new Handler(captureThread.getLooper());
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            RecordingStore.stop();
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            startForegroundInternal();
        } catch (Throwable t) {
            RecordingStore.stop();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null) {
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0);
            Intent data;
            if (Build.VERSION.SDK_INT >= 33) {
                data = intent.getParcelableExtra(EXTRA_DATA, Intent.class);
            } else {
                @SuppressWarnings("deprecation")
                Intent legacy = intent.getParcelableExtra(EXTRA_DATA);
                data = legacy;
            }
            if (data != null) {
                startProjection(resultCode, data);
            }
        }
        return START_NOT_STICKY;
    }

    private void startForegroundInternal() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                this,
                0,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Intent stop = new Intent(this, ScreenCaptureService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
                this,
                1,
                stop,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("StepLens 正在录制")
                .setContentText("点击返回 StepLens 结束录制")
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(openPi)
                .addAction(0, "结束录制", stopPi)
                .build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "StepLens 录制状态",
                NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("录制期间显示 StepLens 正在采集屏幕");
        nm.createNotificationChannel(channel);
    }

    private void startProjection(int resultCode, Intent data) {
        try {
            MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            mediaProjection = manager.getMediaProjection(resultCode, data);
            if (mediaProjection == null) {
                RecordingStore.stop();
                stopSelf();
                return;
            }
            projectionCallback = new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    RecordingStore.stop();
                    stopSelf();
                }
            };
            mediaProjection.registerCallback(projectionCallback, captureHandler);

            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Rect bounds = wm.getMaximumWindowMetrics().getBounds();
                width = bounds.width();
                height = bounds.height();
            }
            if (width <= 0 || height <= 0) {
                DisplayMetrics dm = new DisplayMetrics();
                wm.getDefaultDisplay().getRealMetrics(dm);
                width = dm.widthPixels;
                height = dm.heightPixels;
            }
            if (width <= 0 || height <= 0) {
                RecordingStore.stop();
                stopSelf();
                return;
            }

            imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
            imageReader.setOnImageAvailableListener(this::onImageAvailable, captureHandler);
            virtualDisplay = mediaProjection.createVirtualDisplay(
                    "StepLensRecording",
                    width,
                    height,
                    getResources().getDisplayMetrics().densityDpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                    imageReader.getSurface(),
                    null,
                    captureHandler
            );
        } catch (Throwable t) {
            RecordingStore.stop();
            stopSelf();
        }
    }

    /** 按需截取下一帧到指定文件；服务未就绪或超时则回调失败。 */
    static boolean requestCapture(File file, CaptureCallback callback) {
        ScreenCaptureService svc = instance;
        if (svc == null || svc.captureHandler == null || svc.imageReader == null) return false;
        return svc.enqueueCapture(file, callback);
    }

    private boolean enqueueCapture(File file, CaptureCallback callback) {
        synchronized (lock) {
            pending = new PendingCapture(file, callback);
            if (pendingTimeout != null) captureHandler.removeCallbacks(pendingTimeout);
            pendingTimeout = () -> {
                PendingCapture p;
                synchronized (lock) {
                    p = pending;
                    pending = null;
                    pendingTimeout = null;
                }
                if (p != null && p.callback != null) {
                    p.callback.onResult(false, p.file);
                }
            };
            captureHandler.postDelayed(pendingTimeout, 1500);
        }
        return true;
    }

    private void onImageAvailable(ImageReader reader) {
        Image image = null;
        try {
            image = reader.acquireLatestImage();
        } catch (Throwable ignored) {
            // 忽略偶发的取帧异常
        }
        if (image == null) return;
        try {
            PendingCapture capture;
            synchronized (lock) {
                capture = pending;
                pending = null;
                if (pendingTimeout != null) {
                    captureHandler.removeCallbacks(pendingTimeout);
                    pendingTimeout = null;
                }
            }
            if (capture == null) return;
            boolean ok = false;
            try {
                Image.Plane plane = image.getPlanes()[0];
                ByteBuffer buffer = plane.getBuffer();
                int pixelStride = plane.getPixelStride();
                int rowStride = plane.getRowStride();
                int rowPadding = rowStride - pixelStride * width;
                int bitmapWidth = width + rowPadding / pixelStride;
                Bitmap bitmap = Bitmap.createBitmap(bitmapWidth, height, Bitmap.Config.ARGB_8888);
                bitmap.copyPixelsFromBuffer(buffer);
                Bitmap cropped = bitmap;
                if (bitmapWidth != width) {
                    cropped = Bitmap.createBitmap(bitmap, 0, 0, width, height);
                    bitmap.recycle();
                }
                File parent = capture.file.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                try (FileOutputStream out = new FileOutputStream(capture.file)) {
                    ok = cropped.compress(Bitmap.CompressFormat.JPEG, 82, out);
                }
                cropped.recycle();
            } catch (Throwable ignored) {
                ok = false;
            }
            if (capture.callback != null) {
                capture.callback.onResult(ok, capture.file);
            }
        } finally {
            try {
                image.close();
            } catch (Throwable ignored) {
                // ignore
            }
        }
    }

    @Override
    public void onDestroy() {
        synchronized (lock) {
            if (pendingTimeout != null && captureHandler != null) {
                captureHandler.removeCallbacks(pendingTimeout);
            }
            pending = null;
            pendingTimeout = null;
        }
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Throwable ignored) {
                // ignore
            }
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.close();
            } catch (Throwable ignored) {
                // ignore
            }
            imageReader = null;
        }
        if (mediaProjection != null) {
            try {
                if (projectionCallback != null) {
                    mediaProjection.unregisterCallback(projectionCallback);
                }
                mediaProjection.stop();
            } catch (Throwable ignored) {
                // ignore
            }
            mediaProjection = null;
            projectionCallback = null;
        }
        if (captureThread != null) {
            captureThread.quitSafely();
            captureThread = null;
            captureHandler = null;
        }
        if (instance == this) instance = null;
        super.onDestroy();
    }
}
