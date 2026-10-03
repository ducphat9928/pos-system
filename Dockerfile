# Ảnh Docker cho backend + web (dùng trong deploy/docker-compose.yml).
#   docker build --target backend -t pos-backend .
#   docker build --target web -t pos-web .
FROM node:22-bookworm-slim AS base
ENV CI=true
RUN npm install -g pnpm@9.15.0
WORKDIR /app

FROM base AS build
COPY . .
# Chỉ cài phụ thuộc của backend + web (bỏ qua Electron của desktop).
RUN pnpm install --frozen-lockfile --filter @pos/backend... --filter @pos/web... --filter @pos/mobile...
# App bán hàng mobile build vào apps/web/public/app → web phục vụ tại /app/
RUN pnpm build:types && pnpm --filter @pos/backend build && pnpm --filter @pos/mobile build && pnpm --filter @pos/web build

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
