package vn.poslinhkien.banhang;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

import java.util.ArrayList;
import java.util.List;

/**
 * Loa báo tiền khi app chạy nền (src/voice.ts, src/screens/VoiceCard.tsx):
 * - getToken: token Firebase của máy (null khi bản APK chưa có google-services.json)
 * - setVoice: bật/tắt + âm lượng cho phần Java đọc (PosMessagingService không đọc được localStorage của web)
 * - testVoice: phát thử bằng bộ phát Java
 * - status / openBatterySettings / openAutostartSettings: Xiaomi, Oppo, Vivo… hay diệt app chạy nền → hướng dẫn chủ shop cho phép
 */
@CapacitorPlugin(name = "PosPush")
public class PosPushPlugin extends Plugin {

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("pos.voice", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void getToken(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) {
            JSObject r = new JSObject();
            r.put("token", null);
            r.put("reason", "not_configured");
            call.resolve(r);
            return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            JSObject r = new JSObject();
            if (task.isSuccessful()) r.put("token", task.getResult());
            else {
                r.put("token", null);
                r.put("reason", task.getException() != null ? task.getException().getMessage() : "error");
            }
            call.resolve(r);
        });
    }

    @PluginMethod
    public void setVoice(PluginCall call) {
        prefs(getContext()).edit()
                .putBoolean("enabled", Boolean.TRUE.equals(call.getBoolean("enabled", true)))
                .putFloat("volume", call.getFloat("volume", 1f))
                .apply();
        call.resolve();
    }

    @PluginMethod
    public void testVoice(PluginCall call) {
        JSArray arr = call.getArray("clips", new JSArray());
        List<String> clips = new ArrayList<>();
        try {
            for (int i = 0; i < arr.length(); i++) clips.add(arr.getString(i));
        } catch (Exception e) {
            call.reject("Danh sách đoạn âm không hợp lệ");
            return;
        }
        float volume = prefs(getContext()).getFloat("volume", 1f);
        new Thread(() -> {
            boolean ok = VoicePlayer.play(getContext(), clips, volume);
            JSObject r = new JSObject();
            r.put("ok", ok);
            call.resolve(r);
        }).start();
    }

    @PluginMethod
    public void status(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject r = new JSObject();
        r.put("firebase", !FirebaseApp.getApps(getContext()).isEmpty());
        r.put("ignoringBattery", pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        r.put("manufacturer", Build.MANUFACTURER.toLowerCase());
        call.resolve(r);
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent ask = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
        if (start(ask) || start(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))) call.resolve();
        else call.reject("Máy không có màn cài đặt pin");
    }

    /** Màn "Tự khởi động" của từng hãng; không có thì mở thông tin ứng dụng. */
    @PluginMethod
    public void openAutostartSettings(PluginCall call) {
        String[][] screens = {
                {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
                {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
                {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
                {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
                {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
                {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                {"com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"},
        };
        JSObject r = new JSObject();
        for (String[] s : screens) {
            if (start(new Intent().setComponent(new ComponentName(s[0], s[1])))) {
                r.put("opened", "autostart");
                call.resolve(r);
                return;
            }
        }
        if (start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())))) {
            r.put("opened", "details");
            call.resolve(r);
        } else call.reject("Không mở được cài đặt ứng dụng");
    }

    private boolean start(Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
