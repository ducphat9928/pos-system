package vn.poslinhkien.banhang;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Nhận tiền từ thông báo app MB Bank trên máy này (src/bank-notify.ts, src/screens/BankNotifyCard.tsx):
 * - configure: bật/tắt + địa chỉ máy chủ, license, mã máy cho phần Java tự gửi khi app chạy nền
 * - status: đã cấp quyền đọc thông báo chưa, máy có app MB không, số thông báo chờ gửi, lần gửi cuối, lỗi cuối
 * - openPermissionSettings: màn "Truy cập thông báo" của Android
 * - flush: gửi bù hàng đợi
 */
@CapacitorPlugin(name = "BankNotify")
public class BankNotifyPlugin extends Plugin {

    @PluginMethod
    public void configure(PluginCall call) {
        BankNotifySender.prefs(getContext()).edit()
                .putBoolean("enabled", Boolean.TRUE.equals(call.getBoolean("enabled", false)))
                .putString("serverUrl", call.getString("serverUrl"))
                .putString("token", call.getString("token"))
                .putString("deviceId", call.getString("deviceId"))
                .apply();
        // Vài hãng ngắt dịch vụ đọc thông báo sau khi cập nhật app → xin gắn lại
        if (hasPermission() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                NotificationListenerService.requestRebind(new ComponentName(getContext(), BankNotifyService.class));
            } catch (Exception ignored) {
                // không gắn lại được — Android tự gắn khi có thông báo
            }
        }
        BankNotifySender.flush(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        android.content.SharedPreferences p = BankNotifySender.prefs(getContext());
        JSObject r = new JSObject();
        r.put("permission", hasPermission());
        r.put("enabled", p.getBoolean("enabled", false));
        r.put("bankAppInstalled", bankAppInstalled());
        r.put("queued", BankNotifySender.queued(getContext()));
        long last = p.getLong("lastSentAt", 0);
        r.put("lastSentAt", last > 0 ? last : null);
        r.put("lastError", p.getString("lastError", null));
        call.resolve(r);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Máy không có màn cài đặt quyền đọc thông báo");
        }
    }

    @PluginMethod
    public void flush(PluginCall call) {
        BankNotifySender.flush(getContext());
        call.resolve();
    }

    private boolean hasPermission() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    private boolean bankAppInstalled() {
        PackageManager pm = getContext().getPackageManager();
        for (String pkg : BankNotifySender.PACKAGES) {
            try {
                pm.getPackageInfo(pkg, 0);
                return true;
            } catch (PackageManager.NameNotFoundException ignored) {
                // thử gói tiếp theo
            }
        }
        return false;
    }
}
