package vn.poslinhkien.banhang;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Hàng đợi thông báo ngân hàng chờ gửi lên máy chủ (SharedPreferences "pos.bankNotify") — mất mạng thì giữ lại,
 * gửi bù ở thông báo sau / khi app mở (BankNotifyPlugin.flush). Một luồng gửi lần lượt, cũ trước.
 * Máy chủ trả 400 / 409 (thông báo không hợp lệ, shop không dùng nguồn này) → bỏ; 401 / 403 / lỗi mạng → giữ, thử lại sau.
 */
final class BankNotifySender {
    /** Khớp NOTIFY_PACKAGES ở backend (src/bank/notify-parse.ts). */
    static final Set<String> PACKAGES = new HashSet<>(Arrays.asList("com.mbmobile"));

    private static final int MAX_QUEUE = 100;
    private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();

    private BankNotifySender() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("pos.bankNotify", Context.MODE_PRIVATE);
    }

    static synchronized void enqueue(Context ctx, JSONObject item) {
        SharedPreferences p = prefs(ctx);
        JSONArray q = queue(p);
        q.put(item);
        while (q.length() > MAX_QUEUE) q.remove(0);
        p.edit().putString("queue", q.toString()).apply();
        flush(ctx);
    }

    static int queued(Context ctx) {
        return queue(prefs(ctx)).length();
    }

    static void flush(Context ctx) {
        Context app = ctx.getApplicationContext();
        EXEC.execute(() -> drain(app));
    }

    private static JSONArray queue(SharedPreferences p) {
        try {
            return new JSONArray(p.getString("queue", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static void drain(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String server = p.getString("serverUrl", null);
        String token = p.getString("token", null);
        String device = p.getString("deviceId", null);
        if (server == null || token == null || device == null) return;
        while (true) {
            JSONObject item;
            synchronized (BankNotifySender.class) {
                JSONArray q = queue(p);
                if (q.length() == 0) return;
                item = q.optJSONObject(0);
            }
            int status = item == null ? 400 : post(server + "/pos/bank-notify", token, device, item);
            if (status >= 200 && status < 300) {
                p.edit().putLong("lastSentAt", System.currentTimeMillis()).remove("lastError").apply();
            } else if (status == 400 || status == 409) {
                p.edit().putString("lastError", status == 409 ? "not_selected" : "bad_request").apply();
            } else {
                p.edit().putString("lastError", status == 0 ? "offline" : "http_" + status).apply();
                return; // giữ lại, gửi lại lần sau
            }
            synchronized (BankNotifySender.class) {
                JSONArray q = queue(p);
                if (q.length() > 0) q.remove(0);
                p.edit().putString("queue", q.toString()).apply();
            }
        }
    }

    /** Trả mã HTTP; 0 = không kết nối được. */
    private static int post(String url, String token, String device, JSONObject body) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("content-type", "application/json");
            c.setRequestProperty("authorization", "Bearer " + token);
            c.setRequestProperty("x-device-id", device);
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            return c.getResponseCode();
        } catch (Exception e) {
            return 0;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
