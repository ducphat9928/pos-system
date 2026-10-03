/**
 * API công khai (không cần đăng nhập) cho trang chủ web.
 * - GET /public/plans   bảng giá các gói đang mở bán (is_public)
 */
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { route } from '../http/errors.js';

export const publicRouter = Router();

publicRouter.get(
  '/plans',
  route(async (_req, res) => {
    // plans không bật RLS; chỉ trả cột công khai
    const r = await pool.query(
      `SELECT code, name, description, vertical, price_monthly AS "priceMonthly", price_semiannual AS "priceSemiannual",
              price_yearly AS "priceYearly", limits, features
       FROM plans WHERE is_public ORDER BY vertical DESC, sort_order, price_monthly`,
    );
    res.set('cache-control', 'public, max-age=300');
    res.json(r.rows);
  }),
);
