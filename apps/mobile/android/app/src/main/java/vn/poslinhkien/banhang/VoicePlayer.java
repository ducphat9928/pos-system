package vn.poslinhkien.banhang;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.util.Log;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Phát chuỗi đoạn âm báo tiền (assets/voice/<mã>.mp3 — chép từ packages/ui/src/voice/clips lúc build APK).
 * Các MediaPlayer nối nhau bằng setNextMediaPlayer → đọc liền mạch. Chạy đồng bộ (gọi từ luồng nền),
 * câu sau đợi câu trước đọc xong.
 */
final class VoicePlayer {
    private static final String TAG = "VoicePlayer";
    private static final Object LOCK = new Object();
    private static final Pattern CLIP_ID = Pattern.compile("[a-z0-9_]{1,20}");

    private VoicePlayer() {}

    static boolean play(Context ctx, List<String> clips, float volume) {
        synchronized (LOCK) {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
            // Nhạc đang mở thì nhỏ lại trong lúc đọc
            AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .build();
            List<MediaPlayer> players = new ArrayList<>();
            try {
                for (String id : clips) {
                    if (!CLIP_ID.matcher(id).matches()) continue;
                    MediaPlayer mp = new MediaPlayer();
                    players.add(mp);
                    mp.setAudioAttributes(attrs);
                    try (AssetFileDescriptor afd = ctx.getAssets().openFd("voice/" + id + ".mp3")) {
                        mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                    }
                    mp.setVolume(volume, volume);
                    mp.prepare();
                }
                if (players.isEmpty()) return false;
                for (int i = 0; i + 1 < players.size(); i++) players.get(i).setNextMediaPlayer(players.get(i + 1));

                CountDownLatch done = new CountDownLatch(1);
                players.get(players.size() - 1).setOnCompletionListener(m -> done.countDown());
                for (MediaPlayer mp : players) {
                    mp.setOnErrorListener((m, what, extra) -> {
                        done.countDown();
                        return true;
                    });
                }
                am.requestAudioFocus(focus);
                players.get(0).start();
                return done.await(30, TimeUnit.SECONDS);
            } catch (Exception e) {
                Log.w(TAG, "Không phát được đoạn âm", e);
                return false;
            } finally {
                for (MediaPlayer mp : players) mp.release();
                am.abandonAudioFocusRequest(focus);
            }
        }
    }
}
