/**
 * Webhook ngân hàng. Hiện hỗ trợ SePay (https://docs.sepay.vn — Webhook):
 *   Header: Authorization: Apikey <SEPAY_API_KEY>
 *   Body: { id, gateway, transactionDate "YYYY-MM-DD HH:mm:ss" (giờ VN), accountNumber, content,
 *           transferType "in"|"out", transferAmount, referenceCode, ... }
 * Trả 200 { success: true } cho mọi giao dịch hợp lệ (kể cả trùng) để SePay không gửi lại.
 *
 * - POST /webhooks/sepay       tài khoản nhận cước của chủ dự án (key trong .env)
 * - POST /webhooks/sepay/shop  tài khoản bán hàng của từng shop (key riêng do Admin cấp) → máy POS
 */
import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ingestBankEvent, type BankEvent } from '../bank/ingest.js';
import { pushBankVoice } from '../bank/push.js';
import { ingestShopBankEvent } from '../bank/shop.js';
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

function apiKeyOf(header: string | undefined): string | null {
  const auth = header ?? '';
  return auth.toLowerCase().startsWith('apikey ') ? auth.slice(7).trim() : null;
}

function sepayEvent(body: unknown): BankEvent {
  const b = sepaySchema.parse(body);
  return {
    provider: 'sepay',
    txnId: String(b.id),
    direction: b.transferType,
    amount: b.transferAmount,
    description: b.content ?? b.description ?? '',
    accountNumber: b.accountNumber ?? null,
    transactedAt: parseVnTime(b.transactionDate),
  };
}

webhooksRouter.post(
  '/sepay',
  route(async (req, res) => {
    if (!config.SEPAY_API_KEY) throw new HttpError(503, 'Webhook SePay chưa được cấu hình');
    const key = apiKeyOf(req.headers.authorization);
    if (!key || !safeEqual(key, config.SEPAY_API_KEY)) throw new HttpError(401, 'Sai API key');

    const e = sepayEvent(req.body);
    const result = await ingestBankEvent(e, req.body);
    if (result.status !== 'duplicate') console.log(`[webhook:sepay] ${e.txnId} ${e.amount}đ → ${result.status}`);
    res.json({ success: true, result: result.status });
  }),
);

webhooksRouter.post(
  '/sepay/shop',
  route(async (req, res) => {
    const key = apiKeyOf(req.headers.authorization);
    if (!key) throw new HttpError(401, 'Thiếu API key');
    const e = sepayEvent(req.body);
    const result = await ingestShopBankEvent(key, e, req.body);
    if (result.status === 'bad_key') throw new HttpError(401, 'Sai API key');
    res.json({ success: true, result: result.status });
    // Sau khi trả lời SePay: đánh thức máy Android đang chạy nền để đọc loa (không chặn webhook)
    if (result.status === 'recorded') void pushBankVoice(result.tenantId, e.amount, result.orderCode);
  }),
);
