import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { LicenseClaims } from '@pos/shared-types';
import { config } from '../config.js';

const privateKey: KeyObject = createPrivateKey(Buffer.from(config.LICENSE_PRIVATE_KEY, 'base64').toString('utf8'));
const publicKey: KeyObject = createPublicKey(privateKey);

export const LICENSE_ISSUER = 'pos-backend';
export const LICENSE_AUDIENCE = 'pos-desktop';
export const LICENSE_TYP = 'pos-license';

type Payload = Omit<LicenseClaims, 'iss' | 'aud' | 'iat' | 'sub'>;

/** Ký license (JWS EdDSA). Không đặt `exp` — hạn dùng nằm ở periodEnd, desktop tự tính khi offline. */
export function signLicense(installationId: string, payload: Payload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'EdDSA', typ: LICENSE_TYP })
    .setIssuer(LICENSE_ISSUER)
    .setAudience(LICENSE_AUDIENCE)
    .setSubject(installationId)
    .setIssuedAt()
    .sign(privateKey);
}

export const UNLOCK_TYP = 'pos-unlock';
export const UNLOCK_HOURS = 72;

/** Mã mở khoá khẩn cấp 72 giờ cho cả shop — desktop kiểm chữ ký offline như license. */
export async function signUnlock(tenantId: string): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + UNLOCK_HOURS * 3_600_000);
  const token = await new SignJWT({ tenantId })
    .setProtectedHeader({ alg: 'EdDSA', typ: UNLOCK_TYP })
    .setIssuer(LICENSE_ISSUER)
    .setAudience(LICENSE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(privateKey);
  return { token, expiresAt };
}

export async function verifyLicense(token: string): Promise<LicenseClaims> {
  const { payload, protectedHeader } = await jwtVerify(token, publicKey, {
    issuer: LICENSE_ISSUER,
    audience: LICENSE_AUDIENCE,
    algorithms: ['EdDSA'],
  });
  if (protectedHeader.typ !== LICENSE_TYP) throw new Error('Không phải license token');
  return payload as unknown as LicenseClaims;
}
