import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Bản APK (bước M4): bọc đúng app bán hàng web (build vào cap-www/app) + plugin in Bluetooth ESC/POS.
 * Build: pnpm --filter @pos/mobile apk (xem scripts/build-apk.mjs).
 */
const config: CapacitorConfig = {
  appId: 'vn.poslinhkien.banhang',
  appName: 'POS bán hàng',
  webDir: 'cap-www',
  server: {
    androidScheme: 'https',
    // Đăng nhập Zalo đi qua trang Zalo + máy chủ rồi quay về https://localhost/app/ — cho mở ngay trong app
    allowNavigation: ['*'],
  },
  android: {
    // Chỉ để chạy thử với máy chủ http:// trong mạng nội bộ / máy ảo: POS_ALLOW_HTTP=1 pnpm --filter @pos/mobile apk
    allowMixedContent: process.env['POS_ALLOW_HTTP'] === '1',
  },
};

export default config;
