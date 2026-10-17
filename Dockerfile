# Ảnh Docker cho backend + web (dùng trong deploy/docker-compose.yml).
#   docker build --target backend -t pos-backend .
#   docker build --target web -t pos-web .
FROM node:22-bookworm-slim AS base
ENV CI=true
RUN npm install -g pnpm@9.15.0
WORKDIR /app

FROM base AS build
# Cài phụ thuộc TRƯỚC khi chép mã: chỉ sửa code (package.json / lockfile không đổi) thì Docker dùng lại lớp cài đặt.
# Thêm package vào workspace → thêm một dòng COPY package.json ở đây.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/backend/package.json apps/backend/
COPY apps/desktop/package.json apps/desktop/
COPY apps/mobile/package.json apps/mobile/
COPY apps/web/package.json apps/web/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/ui/package.json packages/ui/
# Chỉ cài phụ thuộc của backend + web + mobile (bỏ qua Electron của desktop). Kho gói pnpm giữ giữa các lần build
# → đổi thư viện chỉ tải gói mới.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter @pos/backend... --filter @pos/web... --filter @pos/mobile...
COPY . .
# App bán hàng mobile build vào apps/web/public/app → web phục vụ tại /app/. Cache của Next giữ giữa các lần build.
RUN --mount=type=cache,id=next-cache,target=/app/apps/web/.next/cache \
    pnpm build:types && pnpm --filter @pos/backend build && pnpm --filter @pos/mobile build && pnpm --filter @pos/web build

FROM build AS backend
ENV NODE_ENV=production
WORKDIR /app/apps/backend
EXPOSE 4000
# Mỗi lần khởi động: tạo role/DB nếu thiếu + migration mới (an toàn khi chạy lại), seed chỉ thêm gói / Admin còn thiếu.
CMD ["sh", "-c", "node dist/db/setup.js && node dist/db/seed.js && exec node dist/index.js"]

FROM build AS web
ENV NODE_ENV=production
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
