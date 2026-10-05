/**
 * Tạo khoá ký bản APK phát hành (một lần duy nhất): pnpm --filter @pos/mobile apk:keygen
 * Kết quả: apps/mobile/keystore/release.jks + keystore.properties (mật khẩu ngẫu nhiên) — git bỏ qua thư mục này.
 * SAO LƯU CẢ THƯ MỤC keystore/ ra nơi an toàn (USB, ổ đám mây riêng): mất khoá thì bản sau không cài đè được bản cũ.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'keystore');
const jks = join(dir, 'release.jks');
if (existsSync(jks)) {
  console.error(`Đã có khoá ${jks} — không tạo lại (tạo lại = khách không cài đè được bản cũ).`);
  process.exit(1);
}

const keytool = [process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin', 'keytool'), 'keytool'].find((p) => {
  try {
    execFileSync(p, ['-help'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
});
if (!keytool) {
  console.error('Không tìm thấy keytool — cài JDK 17 và đặt JAVA_HOME.');
  process.exit(1);
}

mkdirSync(dir, { recursive: true });
const password = randomBytes(18).toString('base64url');
const alias = 'mohang';
// PKCS12: mật khẩu khoá = mật khẩu kho
execFileSync(keytool, [
  '-genkeypair', '-keystore', jks, '-storetype', 'PKCS12', '-alias', alias, '-keyalg', 'RSA', '-keysize', '2048',
  '-validity', '10000', '-storepass', password, '-keypass', password, '-dname', 'CN=Mo Hang, O=Mo Hang, C=VN',
], { stdio: 'inherit' });
writeFileSync(join(dir, 'keystore.properties'), `storeFile=release.jks\nstorePassword=${password}\nkeyAlias=${alias}\nkeyPassword=${password}\n`);
console.log(`\nĐã tạo khoá ký: ${dir}\nHãy sao lưu cả thư mục này ra nơi an toàn — mất khoá thì khách phải gỡ app cài lại.`);
