import { createPublicKey, verify } from 'node:crypto';
import type { LicenseClaims, UnlockClaims } from '@pos/shared-types';
import { LICENSE_PUBLIC_KEY } from './public-key';

const publicKey = createPublicKey(LICENSE_PUBLIC_KEY);

/** Kiểm JWS compact EdDSA với typ mong đợi; trả về payload đã kiểm chữ ký. */
function verifyJws<T extends { iss: string; aud: string }>(token: string, typ: string): T {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Mã sai định dạng');
  const [h, p, s] = parts as [string, string, string];

  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
  if (header.alg !== 'EdDSA' || header.typ !== typ) throw new Error('Mã sai loại / thuật toán');

  const ok = verify(null, Buffer.from(`${h}.${p}`, 'ascii'), publicKey, Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('Chữ ký không hợp lệ');

  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as T;
  if (claims.iss !== 'pos-backend' || claims.aud !== 'pos-desktop') throw new Error('Mã không dành cho ứng dụng này');
  return claims;
}

/**
 * Kiểm license hoàn toàn offline bằng public key nhúng trong app.
 * Sửa bất kỳ byte nào (đổi gói, đổi hạn) → chữ ký sai → từ chối.
 */
export function verifyLicenseToken(token: string): LicenseClaims {
  return verifyJws<LicenseClaims>(token, 'pos-license');
}

/** Mã mở khoá khẩn cấp 72 giờ (Admin cấp) — kiểm chữ ký offline; hạn (exp) do nơi gọi so với giờ chống lùi. */
export function verifyUnlockToken(token: string): UnlockClaims {
  return verifyJws<UnlockClaims>(token, 'pos-unlock');
}
