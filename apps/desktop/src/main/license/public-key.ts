/**
 * Public key Ed25519 dùng để kiểm chữ ký license — sinh bởi `pnpm --filter @pos/backend license:keygen`.
 * Private key tương ứng chỉ nằm trong apps/backend/.env. Đổi khoá = mọi máy phải kích hoạt lại.
 */
export const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEASYR6pw1vgpVNVGbnK5/pCwWYV3vW+gwXg5U5ok27GD8=
-----END PUBLIC KEY-----`;
