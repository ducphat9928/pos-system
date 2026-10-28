package vn.poslinhkien.banhang;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

/**
 * Nguồn nhận tiền "Máy Android (MB)": đọc thông báo biến động số dư của app MB Bank trên máy này
 * → chuyển nguyên văn lên máy chủ (POST /pos/bank-notify, BankNotifySender), máy chủ tách số tiền + mã đơn.
 * Chỉ chạy khi chủ shop bật trong app (Thêm → Nhận tiền từ thông báo MB) và cấp quyền "Đọc thông báo".
 */
public class BankNotifyService extends NotificationListenerService {

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (!BankNotifySender.PACKAGES.contains(sbn.getPackageName())) return;
        if (!BankNotifySender.prefs(this).getBoolean("enabled", false)) return;
        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle ex = n.extras;
        CharSequence title = ex.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence text = ex.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (text == null) text = ex.getCharSequence(Notification.EXTRA_TEXT);
        if (text == null || text.length() == 0) return;
        try {
            JSONObject item = new JSONObject();
            item.put("package", sbn.getPackageName());
            item.put("title", title != null ? title.toString() : "");
            item.put("text", text.toString());
            item.put("postedAt", sbn.getPostTime());
            BankNotifySender.enqueue(this, item);
        } catch (Exception ignored) {
            // thông báo lạ — bỏ qua
        }
    }
}
