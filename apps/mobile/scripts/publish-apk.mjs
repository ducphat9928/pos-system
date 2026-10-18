/**
 * Phát hành APK cho app tự kiểm bản mới (src/components/ApkUpdate.tsx):
 *   pnpm --filter @pos/mobile release:publish [thư mục đích] [--required | --min=1.2.0]
 * Chép release/pos-banhang-<phiên bản>.apk vào <đích>/android/ (mặc định ../backend/updates, VPS: deploy/updates)
 * rồi ghi android/latest.json. Backend phục vụ tại /updates/android/.
 * --required   bản này bắt buộc: máy cũ hơn bị chặn bán tới khi cập nhật (vd. backend đổi API không tương thích)
 * --min=x.y.z  máy cũ hơn x.y.z bị chặn; không truyền thì lấy "apkMinVersion" trong package.json (CI tự phát hành khi tăng
 *              version — .github/workflows/deploy.yml — dùng cách này), không có nữa thì giữ mốc của lần phát hành trước.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version, apkMinVersion } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const args = process.argv.slice(2);
const dest = join(resolve(args.find((a) => !a.startsWith('--')) ?? join(root, '../backend/updates')), 'android');

const file = `pos-banhang-${version}.apk`;
const src = join(root, 'release', file);
if (!existsSync(src)) {
  const debug = existsSync(join(root, 'release', `pos-banhang-${version}-debug.apk`));
  console.error(
    debug
      ? `Chỉ có bản ký khoá debug — tạo khoá phát hành (pnpm --filter @pos/mobile apk:keygen) rồi build lại.`
      : `Thiếu ${src} — chạy "pnpm --filter @pos/mobile apk" trước.`,
  );
  process.exit(1);
}

const latestPath = join(dest, 'latest.json');
const prev = existsSync(latestPath) ? JSON.parse(readFileSync(latestPath, 'utf8')) : null;
const minArg = args.find((a) => a.startsWith('--min='))?.slice(6);
const minVersion = args.includes('--required') ? version : (minArg ?? apkMinVersion ?? prev?.minVersion ?? '0.0.0');

mkdirSync(dest, { recursive: true });
copyFileSync(src, join(dest, file));
const sha256 = createHash('sha256').update(readFileSync(src)).digest('hex');
// latest.json ghi cuối cùng: máy chỉ thấy bản mới khi file APK đã nằm sẵn.
writeFileSync(latestPath, JSON.stringify({ version, minVersion, file, size: statSync(src).size, sha256, publishedAt: new Date().toISOString() }, null, 2) + '\n');
console.log(`Đã phát hành APK ${version} (máy dưới ${minVersion} bắt buộc cập nhật) → ${dest}`);
