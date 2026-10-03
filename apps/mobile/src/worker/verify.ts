/**
 * Thay apps/desktop/src/main/license/verify.ts (node:crypto) trong Worker:
 * kiểm JWS EdDSA offline bằng @noble/ed25519 với cùng public key nhúng trong app desktop.
 */
import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';
import type { LicenseClaims, UnlockClaims } from '@pos/shared-types';
import { LICENSE_PUBLIC_KEY } from '../../../desktop/src/main/license/public-key';

ed.hashes.sha512 = sha512;

function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function fromBase64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return base64ToBytes(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

// PEM SPKI của Ed25519 = 12 byte tiền tố + 32 byte khoá
const publicKey = base64ToBytes(LICENSE_PUBLIC_KEY.replace(/-----[^-]+-----|\s/g, '')).slice(-32);
const utf8 = new TextDecoder();

function verifyJws<T extends { iss: string; aud: string }>(token: string, typ: string): T {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Mã sai định dạng');
  const [h, p, s] = parts as [string, string, string];

  const header = JSON.parse(utf8.decode(fromBase64url(h))) as { alg?: string; typ?: string };
  if (header.alg !== 'EdDSA' || header.typ !== typ) throw new Error('Mã sai loại / thuật toán');

  let ok = false;
  try {
    ok = ed.verify(fromBase64url(s), new TextEncoder().encode(`${h}.${p}`), publicKey);
  } catch {
    ok = false;
  }
  if (!ok) throw new Error('Chữ ký không hợp lệ');

  const claims = JSON.parse(utf8.decode(fromBase64url(p))) as T;
  if (claims.iss !== 'pos-backend' || claims.aud !== 'pos-desktop') throw new Error('Mã không dành cho ứng dụng này');
  return claims;
}

export function verifyLicenseToken(token: string): LicenseClaims {
  return verifyJws<LicenseClaims>(token, 'pos-license');
}

export function verifyUnlockToken(token: string): UnlockClaims {
  return verifyJws<UnlockClaims>(token, 'pos-unlock');
}
