package vn.poslinhkien.banhang;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Set;
import java.util.UUID;

/**
 * In ESC/POS qua Bluetooth cổ điển (SPP) — bước M4.
 * - Máy POS Sunmi (V2, V2s, P2…): máy in gắn sẵn hiện ra như thiết bị Bluetooth "InnerPrinter" 00:11:22:33:44:55, đã ghép sẵn.
 * - Máy in nhiệt Bluetooth rời: ghép đôi trong Cài đặt Android trước, rồi chọn trong app.
 * JS gửi sẵn lệnh ESC/POS (ảnh raster hoá đơn, src/escpos.ts) dạng base64 — plugin chỉ mở kết nối và ghi.
 */
@CapacitorPlugin(
    name = "BtPrinter",
    permissions = { @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }) }
)
public class BtPrinterPlugin extends Plugin {

    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String SUNMI_INNER = "00:11:22:33:44:55";

    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    /** Máy in đã ghép đôi (kể cả máy in gắn sẵn của Sunmi). */
    @PluginMethod
    public void list(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias("bluetooth", call, "listAfterPermission");
            return;
        }
        doList(call);
    }

    @PermissionCallback
    private void listAfterPermission(PluginCall call) {
        if (needsPermission()) {
            call.reject("Chưa cho phép app dùng Bluetooth (Cài đặt → Ứng dụng → POS bán hàng → Quyền)");
            return;
        }
        doList(call);
    }

    @SuppressLint("MissingPermission")
    private void doList(PluginCall call) {
        BluetoothAdapter a = adapter();
        if (a == null) {
            call.reject("Máy này không có Bluetooth");
            return;
        }
        if (!a.isEnabled()) {
            call.reject("Bluetooth đang tắt — bật Bluetooth rồi thử lại");
            return;
        }
        JSArray out = new JSArray();
        Set<BluetoothDevice> bonded = a.getBondedDevices();
        if (bonded != null) {
            for (BluetoothDevice d : bonded) {
                JSObject o = new JSObject();
                o.put("name", d.getName() == null ? d.getAddress() : d.getName());
                o.put("address", d.getAddress());
                o.put("inner", SUNMI_INNER.equals(d.getAddress()));
                out.put(o);
            }
        }
        JSObject res = new JSObject();
        res.put("printers", out);
        call.resolve(res);
    }

    /** { address, data: base64 lệnh ESC/POS } */
    @PluginMethod
    public void print(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias("bluetooth", call, "printAfterPermission");
            return;
        }
        doPrint(call);
    }

    @PermissionCallback
    private void printAfterPermission(PluginCall call) {
        if (needsPermission()) {
            call.reject("Chưa cho phép app dùng Bluetooth");
            return;
        }
        doPrint(call);
    }

    @SuppressLint("MissingPermission")
    private void doPrint(PluginCall call) {
        String address = call.getString("address");
        String data = call.getString("data");
        if (address == null || data == null) {
            call.reject("Thiếu máy in hoặc nội dung in");
            return;
        }
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) {
            call.reject("Bluetooth đang tắt — bật Bluetooth rồi thử lại");
            return;
        }
        byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        // Kết nối Bluetooth chặn luồng — chạy nền, trả kết quả khi in xong
        new Thread(() -> {
            BluetoothSocket socket = null;
            try {
                // Dừng dò thiết bị cho kết nối nhanh hơn — Android 12+ cần thêm quyền BLUETOOTH_SCAN, không có thì bỏ qua
                try {
                    a.cancelDiscovery();
                } catch (SecurityException ignored) {
                    // không ảnh hưởng việc in
                }
                BluetoothDevice device = a.getRemoteDevice(address);
                socket = device.createRfcommSocketToServiceRecord(SPP);
                socket.connect();
                OutputStream out = socket.getOutputStream();
                // Ghi từng phần nhỏ để máy in rẻ tiền (bộ đệm nhỏ) không mất dữ liệu
                final int chunk = 1024;
                for (int i = 0; i < bytes.length; i += chunk) {
                    out.write(bytes, i, Math.min(chunk, bytes.length - i));
                    out.flush();
                    Thread.sleep(15);
                }
                Thread.sleep(300); // chờ máy in nhận hết trước khi đóng kết nối
                call.resolve();
            } catch (IOException e) {
                call.reject("Không kết nối được máy in — kiểm tra máy in đã bật, đã ghép đôi và còn giấy");
            } catch (Exception e) {
                call.reject("In lỗi: " + e.getMessage());
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (IOException ignored) {
                        // đã đóng
                    }
                }
            }
        }).start();
    }
}
