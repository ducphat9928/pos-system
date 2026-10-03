/**
 * Hàm thuần (không React hook) — tách riêng khỏi index.ts ('use client')
 * để Server Component của Next.js gọi trực tiếp được.
 */
export { cx } from './cx';
export { formatVnd, parseVnd } from './money';
