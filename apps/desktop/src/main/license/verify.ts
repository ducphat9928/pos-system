import { createPublicKey, verify } from 'node:crypto';
import type { LicenseClaims } from '@pos/shared-types';
import { LICENSE_PUBLIC_KEY } from './public-key';

const publicKey = createPublicKey(LICENSE_PUBLIC_KEY);

/**
 * Kiểm license (JWS compact, EdDSA) hoàn toàn offline bằng public key nhúng trong app.
 * Sửa bất kỳ byte nào (đổi gói, đổi hạn) → chữ ký sai → từ chối.
 */
export function verifyLicenseToken(token: string): LicenseClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('License sai định dạng');
  const [h, p, s] = parts as [string, string, string];

  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
  if (header.alg !== 'EdDSA' || header.typ !== 'pos-license') throw new Error('License sai thuật toán');

  const ok = verify(null, Buffer.from(`${h}.${p}`, 'ascii'), publicKey, Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('Chữ ký license không hợp lệ');

  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as LicenseClaims;
  if (claims.iss !== 'pos-backend' || claims.aud !== 'pos-desktop') throw new Error('License không dành cho ứng dụng này');
  return claims;
}
