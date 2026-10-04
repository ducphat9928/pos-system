import { jwtVerify, SignJWT } from 'jose';
import { config } from '../config.js';

const secret = new TextEncoder().encode(config.JWT_SECRET);
const ISSUER = 'pos-backend';
const AUDIENCE = 'pos-admin';

export type AdminRole = 'super_admin' | 'technician';

export interface AdminClaims {
  sub: string;
  role: AdminRole;
  email: string;
}

export function signAdminToken(claims: AdminClaims): Promise<string> {
  return new SignJWT({ role: claims.role, email: claims.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(secret);
}

export async function verifyAdminToken(token: string): Promise<AdminClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] });
  const role = payload['role'];
  if (typeof payload.sub !== 'string' || (role !== 'super_admin' && role !== 'technician')) throw new Error('Token không hợp lệ');
  return { sub: payload.sub, role, email: String(payload['email'] ?? '') };
}

// ---------- Chủ shop (cổng /portal) — audience riêng: token chủ shop không dùng được cho Admin và ngược lại ----------

const OWNER_AUDIENCE = 'pos-owner';

export interface OwnerClaims {
  sub: string;
  tenantId: string;
  email: string;
}

export function signOwnerToken(claims: OwnerClaims): Promise<string> {
  return new SignJWT({ tenantId: claims.tenantId, email: claims.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(OWNER_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(secret);
}

export async function verifyOwnerToken(token: string): Promise<OwnerClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: OWNER_AUDIENCE, algorithms: ['HS256'] });
  if (typeof payload.sub !== 'string' || typeof payload['tenantId'] !== 'string') throw new Error('Token không hợp lệ');
  return { sub: payload.sub, tenantId: payload['tenantId'], email: String(payload['email'] ?? '') };
}

// ---------- Màn hình khách / hộp QR (thiết bị quầy) — chỉ nhận trạng thái hiển thị của đúng một máy POS ----------

const DISPLAY_AUDIENCE = 'pos-display';

export interface DisplayClaims {
  /** id thiết bị (display_devices) */
  sub: string;
  tenantId: string;
  /** id máy POS (pos_installations) mà màn hình này đi theo */
  installationId: string;
}

export function signDisplayToken(claims: DisplayClaims): Promise<string> {
  return new SignJWT({ tenantId: claims.tenantId, installationId: claims.installationId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(DISPLAY_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('400d')
    .sign(secret);
}

export async function verifyDisplayToken(token: string): Promise<DisplayClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: DISPLAY_AUDIENCE, algorithms: ['HS256'] });
  if (typeof payload.sub !== 'string' || typeof payload['tenantId'] !== 'string' || typeof payload['installationId'] !== 'string') throw new Error('Token không hợp lệ');
  return { sub: payload.sub, tenantId: payload['tenantId'], installationId: payload['installationId'] };
}
