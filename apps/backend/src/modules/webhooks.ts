/**
 * Webhook ngân hàng. Hiện hỗ trợ SePay (https://docs.sepay.vn — Webhook):
 *   Header: Authorization: Apikey <SEPAY_API_KEY>
 *   Body: { id, gateway, transactionDate "YYYY-MM-DD HH:mm:ss" (giờ VN), accountNumber, content,
 *           transferType "in"|"out", transferAmount, referenceCode, ... }
 * Trả 200 { success: true } cho mọi giao dịch hợp lệ (kể cả trùng) để SePay không gửi lại.
 */
import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ingestBankEvent } from '../bank/ingest.js';
import { config } from '../config.js';
import { HttpError, route } from '../http/errors.js';

export const webhooksRouter = Router();

const sepaySchema = z.object({
  id: z.union([z.number(), z.string()]),
  gateway: z.string().optional(),
  transactionDate: z.string(),
  accountNumber: z.string().nullish(),
  content: z.string().nullish(),
  description: z.string().nullish(),
  transferType: z.enum(['in', 'out']),
  transferAmount: z.number().int().nonnegative(),
  referenceCode: z.string().nullish(),
});

/** "2026-10-03 14:02:37" (giờ Việt Nam) → Date. */
function parseVnTime(s: string): Date {
  const d = new Date(`${s.trim().replace(' ', 'T')}+07:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

webhooksRouter.post(
  '/sepay',
  route(async (req, res) => {
    if (!config.SEPAY_API_KEY) throw new HttpError(503, 'Webhook SePay chưa được cấu hình');
    const auth = req.headers.authorization ?? '';
    const key = auth.replace(/^Apikey\s+/i, '');
    if (!auth.toLowerCase().startsWith('apikey ') || !safeEqual(key, config.SEPAY_API_KEY)) throw new HttpError(401, 'Sai API key');

    const b = sepaySchema.parse(req.body);
    const result = await ingestBankEvent(
      {
        provider: 'sepay',
        txnId: String(b.id),
        direction: b.transferType,
        amount: b.transferAmount,
        description: b.content ?? b.description ?? '',
        accountNumber: b.accountNumber ?? null,
        transactedAt: parseVnTime(b.transactionDate),
      },
      req.body,
    );
    if (result.status !== 'duplicate') console.log(`[webhook:sepay] ${b.id} ${b.transferAmount}đ → ${result.status}`);
    res.json({ success: true, result: result.status });
  }),
);
