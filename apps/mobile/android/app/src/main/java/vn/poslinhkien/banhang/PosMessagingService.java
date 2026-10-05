package vn.poslinhkien.banhang;

import android.content.SharedPreferences;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/**
 * Tin đẩy "tiền vào" từ máy chủ (apps/backend/src/bank/push.ts): Android đánh thức app kể cả khi đã tắt / khoá màn hình
 * → đọc "ting … Đã nhận … đồng". App đang mở trên màn hình thì bỏ qua — phần web tự đọc (kèm "đơn còn thiếu").
 */
public class PosMessagingService extends FirebaseMessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        if (!"bank".equals(data.get("type")) || MainActivity.inForeground) return;
        SharedPreferences prefs = PosPushPlugin.prefs(this);
        if (!prefs.getBoolean("enabled", true)) return;
        String clips = data.get("clips");
        if (clips == null || clips.isEmpty()) return;
        List<String> list = new ArrayList<>();
        list.add("ting");
        list.addAll(Arrays.asList(clips.split(",")));
        // Chạy ngay trên luồng nền của dịch vụ: trả về sớm thì Android có thể dừng tiến trình giữa chừng
        VoicePlayer.play(this, list, prefs.getFloat("volume", 1f));
    }

    @Override
    public void onNewToken(@NonNull String token) {
        // Token mới gửi lên máy chủ lần tới mở app (registerPush trong src/voice.ts) — cần license nằm phía web
    }
}
