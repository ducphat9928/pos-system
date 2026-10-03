import type { NextConfig } from 'next';

const config: NextConfig = {
  // @pos/ui là mã nguồn TypeScript trong workspace → Next tự biên dịch.
  transpilePackages: ['@pos/ui'],
  poweredByHeader: false,
  // App bán hàng mobile (apps/mobile build vào public/app). Bản thật: Caddy chuyển /app/ → /app/index.html.
  async rewrites() {
    return [{ source: '/app', destination: '/app/index.html' }];
  },
};

export default config;
