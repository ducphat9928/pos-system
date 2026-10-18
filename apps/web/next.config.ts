import type { NextConfig } from 'next';

const config: NextConfig = {
  // @pos/ui là mã nguồn TypeScript trong workspace → Next tự biên dịch.
  transpilePackages: ['@pos/ui'],
  poweredByHeader: false,
  // Ẩn nút chữ "N" của Next ở góc trái dưới khi chạy dev (bản build vốn không có)
  devIndicators: false,
  // App bán hàng mobile (apps/mobile build vào public/app). Bản thật: Caddy chuyển /app/ → /app/index.html.
  // Trang tải app chuyển vào cổng (chỉ chủ shop / thu ngân đã đăng nhập) — link cũ vẫn dùng được
  async redirects() {
    return [{ source: '/tai-app', destination: '/portal/download', permanent: false }];
  },
  async rewrites() {
    return [{ source: '/app', destination: '/app/index.html' }];
  },
};

export default config;
