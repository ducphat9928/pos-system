// Chép bản cài vừa build (latest.yml + .exe + .blockmap) vào thư mục /updates của backend.
// Dùng: pnpm --filter @pos/desktop release:publish [thư mục đích]  (mặc định ../backend/updates)
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const src = join(root, 'release', version);
const dest = resolve(process.argv[2] ?? join(root, '../backend/updates'));

const exe = `PosLinhKien-Setup-${version}.exe`;
const files = ['latest.yml', exe, `${exe}.blockmap`];
for (const f of files) {
  if (!existsSync(join(src, f))) {
    console.error(`Thiếu ${join(src, f)} — chạy "pnpm dist:desktop" trước.`);
    process.exit(1);
  }
}
mkdirSync(dest, { recursive: true });
// latest.yml chép cuối cùng: máy POS chỉ thấy bản mới khi file cài đã nằm sẵn.
for (const f of [exe, `${exe}.blockmap`, 'latest.yml']) copyFileSync(join(src, f), join(dest, f));
console.log(`Đã phát hành ${version} → ${dest}`);
