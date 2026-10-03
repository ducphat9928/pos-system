/**
 * pnpm license:keygen — tạo cặp khoá Ed25519 ký license (chỉ chạy MỘT lần cho cả hệ thống).
 * - Private key → LICENSE_PRIVATE_KEY trong apps/backend/.env (KHÔNG commit, mất là phải phát hành lại app)
 * - Public key  → apps/desktop/src/main/license/public-key.ts (commit, nhúng vào app desktop)
 * Đã có khoá thì không làm gì (tránh vô hiệu hoá license đang dùng).
 */
import { generateKeyPairSync } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
const pubPath = fileURLToPath(new URL('../../../desktop/src/main/license/public-key.ts', import.meta.url));

const env = readFileSync(envPath, 'utf8');
if (/^LICENSE_PRIVATE_KEY=.+$/m.test(env)) {
  console.log('· Đã có LICENSE_PRIVATE_KEY — giữ nguyên (xoá dòng đó trong .env nếu thật sự muốn tạo khoá mới).');
  process.exit(0);
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privB64 = Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).toString('base64');
const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string;

const line = `LICENSE_PRIVATE_KEY=${privB64}\n`;
if (/^LICENSE_PRIVATE_KEY=$/m.test(env)) writeFileSync(envPath, env.replace(/^LICENSE_PRIVATE_KEY=$/m, line.trimEnd()));
else appendFileSync(envPath, (env.endsWith('\n') ? '' : '\n') + line);

mkdirSync(dirname(pubPath), { recursive: true });
writeFileSync(
  pubPath,
  `/**
 * Public key Ed25519 dùng để kiểm chữ ký license — sinh bởi \`pnpm --filter @pos/backend license:keygen\`.
 * Private key tương ứng chỉ nằm trong apps/backend/.env. Đổi khoá = mọi máy phải kích hoạt lại.
 */
export const LICENSE_PUBLIC_KEY = \`${pubPem.trim()}\`;
`,
);
console.log('✓ Đã ghi LICENSE_PRIVATE_KEY vào apps/backend/.env');
console.log('✓ Đã ghi public key vào apps/desktop/src/main/license/public-key.ts');
