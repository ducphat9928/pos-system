import type { NextConfig } from 'next';

const config: NextConfig = {
  // @pos/ui là mã nguồn TypeScript trong workspace → Next tự biên dịch.
  transpilePackages: ['@pos/ui'],
  poweredByHeader: false,
};

export default config;
