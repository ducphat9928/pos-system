package vn.poslinhkien.banhang;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Mở link tải bản APK mới bằng trình duyệt của máy (src/components/ApkUpdate.tsx):
 * trình duyệt tải file về, người dùng bấm vào là trình cài của Android cài đè — dữ liệu trong app giữ nguyên
 * (cùng khoá ký, xem scripts/keygen.mjs).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("Địa chỉ tải không hợp lệ");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Máy chưa có trình duyệt để tải bản mới");
        }
    }
}
