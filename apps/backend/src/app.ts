import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { errorHandler, HttpError } from './http/errors.js';
import { authRateLimit, posRateLimit, publicRateLimit } from './http/rate-limit.js';
import { activationRouter } from './modules/activation.js';
import { adminAuthRouter } from './modules/admin-auth.js';
import { adminUsersRouter } from './modules/admin-users.js';
import { bankWebhooksRouter } from './modules/bank-webhooks.js';
import { billingRouter } from './modules/billing.js';
import { devicePhotosRouter } from './modules/device-photos.js';
import { devicesRouter } from './modules/devices.js';
import { suppliesRouter } from './modules/supplies.js';
import { expirationRouter } from './modules/expiration.js';
import { notificationsRouter } from './modules/notifications.js';
import { overviewRouter } from './modules/overview.js';
import { bankUsageRouter } from './modules/bank-usage.js';
import { paymentStatsRouter } from './modules/payment-stats.js';
import { posRouter } from './modules/pos.js';
import { publicRouter } from './modules/public.js';
import { adminLeadsRouter, publicLeadsRouter } from './modules/leads.js';
import { adminIncidentsRouter, portalIncidentsRouter, posIncidentsRouter, publicSupportRouter } from './modules/incidents.js';
import { posDisplayRouter, publicDisplayRouter } from './modules/display.js';
import { posQrRouter, publicOrderRouter } from './modules/qr-order.js';
import { ownerAdminRouter, portalRouter } from './modules/portal.js';
import { portalPayrollRouter, posAttendanceRouter } from './modules/payroll.js';
import { webhooksRouter } from './modules/webhooks.js';
import { plansRouter } from './modules/plans.js';
import { syncRouter } from './modules/sync.js';
import { storageRouter } from './modules/storage.js';
import { zaloAdminRouter, zaloLoginRouter } from './modules/zalo-login.js';
import { tenantsRouter } from './modules/tenants.js';

const posCors: express.RequestHandler = (req, res, next) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('cross-origin-resource-policy', 'cross-origin');
  if (req.method !== 'OPTIONS') return next();
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('access-control-allow-headers', 'authorization, content-type, content-encoding, x-device-id');
  res.setHeader('access-control-max-age', '86400');
  res.status(204).end();
};

/** Chưa đăng nhập, mỗi lượt băm mật khẩu / kiểm mã — giới hạn chặt theo IP. */
const AUTH_PATHS = ['/admin/auth/login', '/portal/auth/login', '/pos/activate', '/pos/login', '/auth/zalo'];

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY > 0) app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet());
  // App bán hàng PWA (bước M2) chạy trên tên miền web, gọi /pos và /sync bằng Bearer token — không dùng cookie nên mở mọi origin.
  // Đặt trước giới hạn tần suất để cả phản hồi 429 cũng có header CORS (app điện thoại đọc được, tự lùi lại).
  // /updates/android: bản APK đọc latest.json để tự kiểm bản mới.
  app.use(['/pos', '/sync', '/auth', '/public/display', '/updates/android'], posCors);
  // Giới hạn tần suất theo máy, trước khi đọc body (máy spam không tốn CPU giải nén / parse)
  app.use(['/pos', '/sync'], posRateLimit);
  // Đăng nhập / route công khai: giới hạn theo IP khách (sau Cloudflare + Caddy là IP thật) và body nhỏ — chỉ cần vài KB,
  // đọc trước body 5 MB chung bên dưới (express.json bỏ qua body đã đọc)
  app.use(AUTH_PATHS, authRateLimit);
  app.use('/public', publicRateLimit);
  app.use([...AUTH_PATHS, '/public'], express.json({ limit: '64kb' }));
  // /sync/push gửi tới 500 dòng mỗi lần; máy POS gửi body nén gzip (content-encoding) — express tự giải nén
  app.use(express.json({ limit: '5mb' }));

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, db: 'up' });
    } catch {
      res.status(503).json({ ok: false, db: 'down' });
    }
  });

  // Bản cập nhật app desktop (electron-updater, nguồn generic) và APK (android/latest.json — apps/mobile/scripts/publish-apk.mjs).
  // latest.yml / latest.json không cache để máy thấy bản mới ngay.
  const updatesDir = isAbsolute(config.UPDATES_DIR)
    ? config.UPDATES_DIR
    : resolve(fileURLToPath(new URL('..', import.meta.url)), config.UPDATES_DIR);
  app.use(
    '/updates',
    express.static(updatesDir, {
      index: false,
      dotfiles: 'ignore',
      setHeaders: (res, path) => res.setHeader('cache-control', /\.(yml|json)$/.test(path) ? 'no-cache' : 'public, max-age=86400'),
    }),
  );

  app.use('/admin/auth', adminAuthRouter);
  // Thiết bị mount trước: các router /admin phía sau chặn mọi đường dẫn với requireAdmin('super_admin'), kỹ thuật viên chỉ dùng được 2 router này.
  app.use('/admin', devicePhotosRouter);
  app.use('/admin', suppliesRouter);
  app.use('/admin', devicesRouter);
  app.use('/admin/tenants', tenantsRouter);
  app.use('/admin/plans', plansRouter);
  app.use('/admin', activationRouter);
  app.use('/admin', billingRouter);
  app.use('/admin', expirationRouter);
  app.use('/admin', bankWebhooksRouter);
  app.use('/admin', ownerAdminRouter);
  app.use('/admin', notificationsRouter);
  app.use('/admin', overviewRouter);
  app.use('/admin', paymentStatsRouter);
  app.use('/admin', bankUsageRouter);
  app.use('/admin', adminUsersRouter);
  app.use('/admin/integrations', zaloAdminRouter);
  app.use('/admin/storage', storageRouter);
  app.use('/pos', posRouter);
  app.use('/pos', posQrRouter);
  app.use('/sync', syncRouter);
  app.use('/portal', portalRouter);
  app.use('/portal', portalPayrollRouter);
  app.use('/pos', posAttendanceRouter);
  app.use('/public/order', publicOrderRouter);
  app.use('/auth/zalo', zaloLoginRouter);
  app.use('/pos', posDisplayRouter);
  app.use('/public/display', publicDisplayRouter);
  app.use('/public', publicLeadsRouter);
  app.use('/public', publicSupportRouter);
  app.use('/public', publicRouter);
  app.use('/admin', adminLeadsRouter);
  app.use('/admin', adminIncidentsRouter);
  app.use('/portal', portalIncidentsRouter);
  app.use('/pos', posIncidentsRouter);
  app.use('/webhooks', webhooksRouter);

  app.use((_req, _res, next) => next(new HttpError(404, 'Không tìm thấy đường dẫn')));
  app.use(errorHandler);
  return app;
}
