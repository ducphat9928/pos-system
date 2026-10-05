/**
 * Build bản APK app bán hàng (bước M4): pnpm --filter @pos/mobile apk
 *   POS_SERVER_URL=https://api.ten-mien.vn  → điền sẵn địa chỉ máy chủ ở màn đăng nhập (không có thì người dùng tự nhập)
 *   POS_ALLOW_HTTP=1                         → CHỈ để chạy thử với máy chủ http:// (máy ảo: http://10.0.2.2:4000)
 * Cần: JDK 17, Android SDK (platform 34, build-tools 34) — ANDROID_HOME hoặc thư mục mặc định.
 * Kết quả: apps/mobile/release/pos-banhang-<phiên bản>.apk, ký bằng khoá phát hành ở apps/mobile/keystore/
 *   (tạo một lần: pnpm --filter @pos/mobile apk:keygen). Chưa có khoá → pos-banhang-<phiên bản>-debug.apk, chỉ để chạy thử.
 * Phát hành cho máy khách tự cập nhật: pnpm --filter @pos/mobile release:publish (scripts/publish-apk.mjs).
 * Loa báo tiền khi chạy nền cần android/app/google-services.json (Firebase Console → Project settings → app Android
 * vn.poslinhkien.banhang); không có vẫn build được, chỉ không nhận tin đẩy.
 */
import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', cwd: root, ...opts });

const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Android', 'Sdk'), join(homedir(), 'AppData', 'Local', 'Android', 'Sdk')].find(
  (p) => p && existsSync(join(p, 'platforms')),
);
if (!sdk) {
  console.error('Không tìm thấy Android SDK — đặt ANDROID_HOME (cần platforms;android-34, build-tools;34.0.0).');
  process.exit(1);
}

// 1. App web → cap-www/app (giữ base /app/ như bản web), trang gốc chuyển vào /app/
const env = { ...process.env };
if (process.env.POS_SERVER_URL) env.MAIN_VITE_DEFAULT_SERVER = process.env.POS_SERVER_URL.replace(/\/+$/, '');
run('npx vite build --outDir cap-www/app --emptyOutDir', { env });
writeFileSync(join(root, 'cap-www', 'index.html'), '<!doctype html><meta charset="utf-8"><script>location.replace("/app/index.html")</script>\n');

// 2. Chép vào project Android
run('npx cap sync android');

// Đoạn âm loa báo tiền cho phần Java (PosMessagingService đọc assets/voice/<mã>.mp3)
const voiceDir = join(root, 'android', 'app', 'src', 'main', 'assets', 'voice');
rmSync(voiceDir, { recursive: true, force: true });
cpSync(join(root, '..', '..', 'packages', 'ui', 'src', 'voice', 'clips'), voiceDir, { recursive: true });
if (!existsSync(join(root, 'android', 'app', 'google-services.json'))) {
  console.warn('\n⚠ Chưa có android/app/google-services.json — app chỉ đọc loa báo tiền khi đang mở trên màn hình.\n');
}
// 3. Gradle
writeFileSync(join(root, 'android', 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '/')}\n`);
const gradlew = `"${join(root, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')}"`;
const allowHttp = process.env.POS_ALLOW_HTTP === '1' ? ' -PallowHttp=true' : '';
const [major = 0, minor = 0, patch = 0] = pkg.version.split('.').map(Number);
const versionCode = major * 10000 + minor * 100 + patch;
const signed = existsSync(join(root, 'keystore', 'keystore.properties'));
if (!signed) console.warn('\n⚠ Chưa có khoá phát hành (pnpm --filter @pos/mobile apk:keygen) — build bản debug, chỉ để chạy thử.\n');
const task = signed ? 'assembleRelease' : 'assembleDebug';
run(`${gradlew} ${task} -PversionName=${pkg.version} -PversionCode=${versionCode}${allowHttp}`, {
  cwd: join(root, 'android'),
  env: { ...process.env, ANDROID_HOME: sdk },
});

// 4. Đặt tên dễ hiểu
const out = join(root, 'release');
mkdirSync(out, { recursive: true });
const apk = join(out, `pos-banhang-${pkg.version}${signed ? '' : '-debug'}.apk`);
const built = signed ? ['release', 'app-release.apk'] : ['debug', 'app-debug.apk'];
copyFileSync(join(root, 'android', 'app', 'build', 'outputs', 'apk', ...built), apk);
console.log(`\nXong: ${apk}`);
