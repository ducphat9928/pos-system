package vn.poslinhkien.banhang;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** App đang hiện trên màn hình → phần web tự đọc loa, PosMessagingService bỏ qua tin đẩy. */
    static volatile boolean inForeground = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin trong app (không qua npm) phải đăng ký trước super.onCreate
        registerPlugin(BtPrinterPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(PosPushPlugin.class);
        registerPlugin(BankNotifyPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        inForeground = true;
    }

    @Override
    public void onPause() {
        inForeground = false;
        super.onPause();
    }
}
