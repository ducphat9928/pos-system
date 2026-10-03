import express from 'express';
import helmet from 'helmet';
import { pool } from './db/pool.js';
import { errorHandler, HttpError } from './http/errors.js';
import { activationRouter } from './modules/activation.js';
import { adminAuthRouter } from './modules/admin-auth.js';
import { bankWebhooksRouter } from './modules/bank-webhooks.js';
import { billingRouter } from './modules/billing.js';
import { devicesRouter } from './modules/devices.js';
import { expirationRouter } from './modules/expiration.js';
import { notificationsRouter } from './modules/notifications.js';
import { posRouter } from './modules/pos.js';
import { publicRouter } from './modules/public.js';
import { ownerAdminRouter, portalRouter } from './modules/portal.js';
import { webhooksRouter } from './modules/webhooks.js';
import { plansRouter } from './modules/plans.js';
import { syncRouter } from './modules/sync.js';
import { tenantsRouter } from './modules/tenants.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  // /sync/push gửi tới 500 dòng mỗi lần
  app.use(express.json({ limit: '5mb' }));

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, db: 'up' });
    } catch {
      res.status(503).json({ ok: false, db: 'down' });
    }
  });

  app.use('/admin/auth', adminAuthRouter);
  app.use('/admin/tenants', tenantsRouter);
  app.use('/admin/plans', plansRouter);
  app.use('/admin', activationRouter);
  app.use('/admin', billingRouter);
  app.use('/admin', expirationRouter);
  app.use('/admin', bankWebhooksRouter);
  app.use('/admin', devicesRouter);
  app.use('/admin', ownerAdminRouter);
  app.use('/admin', notificationsRouter);
  app.use('/pos', posRouter);
  app.use('/sync', syncRouter);
  app.use('/portal', portalRouter);
  app.use('/public', publicRouter);
  app.use('/webhooks', webhooksRouter);

  app.use((_req, _res, next) => next(new HttpError(404, 'Không tìm thấy đường dẫn')));
  app.use(errorHandler);
  return app;
}
