import { createHash, randomInt } from 'node:crypto';
import { OFFLINE_DAYS, type LicenseClaims, type OfflineMode, type PlanFeatures, type PlanLimits, type ShopType, type TenantStatus } from '@pos/shared-types';
import { computeLockFrom, loadHolidays } from '../billing/expiration.js';
import type { Db } from '../db/pool.js';
import { HttpError } from '../http/errors.js';

/** Dùng thử 7 ngày (ADMIN_PLAN mục 5.1): theo gói đã chọn cho shop (tenants.preferred_plan_id), chưa chọn thì gói này. */
export const TRIAL_PLAN_CODE = 'retail_pro';
export const TRIAL_DAYS = 7;
export const ACTIVATION_CODE_DAYS = 7;

// Bỏ I, O, 0, 1 để đọc qua điện thoại / Zalo không nhầm.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Mã kích hoạt dạng MINHPHAT-7K2Q9X (mã shop + 6 ký tự ngẫu nhiên ≈ 10^9 tổ hợp). */
export function generateActivationCode(tenantCode: string): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `${tenantCode}-${suffix}`;
}

/** Chuẩn hoá mã người dùng gõ (thường/hoa, khoảng trắng) trước khi băm. */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '');
}

export function hashCode(code: string): string {
  return createHash('sha256').update(normalizeCode(code)).digest('hex');
}

const NO_FEATURES: PlanFeatures = {
  serialTracking: false,
  batchExpiry: false,
  cloudSync: false,
  bankWebhook: false,
  tts: false,
  zaloOa: false,
  tableMap: false,
  kitchenPrint: false,
  kds: false,
  recipes: false,
  commissions: false,
  qrOrder: false,
  payroll: false,
  timeBilling: false,
  reservations: false,
};

/** Tạo gói dùng thử nếu shop chưa có gói hiệu lực. Gọi trong transaction. */
export async function ensureTrialSubscription(db: Db, tenantId: string): Promise<void> {
  const live = await db.query("SELECT 1 FROM subscriptions WHERE tenant_id = $1 AND status <> 'cancelled'", [tenantId]);
  if (live.rowCount) return;
  // Dùng thử theo gói đã chọn cho shop (theo loại hình), chưa chọn thì gói mặc định
  const plan = await db.query<{ id: string | null }>(
    'SELECT COALESCE((SELECT preferred_plan_id FROM tenants WHERE id = $1), (SELECT id FROM plans WHERE code = $2)) AS id',
    [tenantId, TRIAL_PLAN_CODE],
  );
  if (!plan.rows[0]?.id) throw new HttpError(500, `Thiếu gói ${TRIAL_PLAN_CODE} — chạy pnpm db:seed`);
  await db.query(
    `INSERT INTO subscriptions (tenant_id, plan_id, billing_cycle, price, status, current_period_start, current_period_end)
     VALUES ($1, $2, 'monthly', 0, 'trial', now(), now() + make_interval(days => $3))`,
    [tenantId, plan.rows[0].id, TRIAL_DAYS],
  );
  await db.query("UPDATE tenants SET status = 'trial' WHERE id = $1 AND status = 'lead'", [tenantId]);
}

/** Đếm máy đang hoạt động của shop (không tính máy đã thu hồi). */
export async function activeInstallations(db: Db, tenantId: string): Promise<number> {
  const r = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM pos_installations WHERE tenant_id = $1 AND revoked_at IS NULL', [
    tenantId,
  ]);
  return r.rows[0]!.n;
}

/** Gom dữ liệu hiện tại của shop + gói thành nội dung license. */
export async function buildLicensePayload(db: Db, installationId: string): Promise<Omit<LicenseClaims, 'iss' | 'aud' | 'iat' | 'sub'>> {
  const r = await db.query<{
    tenant_id: string;
    code: string;
    name: string;
    status: TenantStatus;
    device_id: string;
    terminal_no: number;
    plan_code: string | null;
    plan_name: string | null;
    billing_cycle: 'monthly' | 'semiannual' | 'yearly' | null;
    sub_status: 'trial' | 'active' | null;
    period_end: Date | null;
    features: Partial<PlanFeatures> | null;
    limits: PlanLimits | null;
    offline_mode: OfflineMode;
    shop_type: ShopType;
  }>(
    `SELECT t.id AS tenant_id, t.code, t.name, t.status, t.offline_mode, t.shop_type, i.device_id, i.terminal_no,
            p.code AS plan_code, p.name AS plan_name, s.billing_cycle, s.status AS sub_status,
            s.current_period_end AS period_end, p.features, p.limits
     FROM pos_installations i
     JOIN tenants t ON t.id = i.tenant_id
     LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled'
     LEFT JOIN plans p ON p.id = s.plan_id
     WHERE i.id = $1`,
    [installationId],
  );
  const row = r.rows[0];
  if (!row) throw new HttpError(404, 'Không tìm thấy máy POS');
  return {
    tenant: { id: row.tenant_id, code: row.code, name: row.name, status: row.status, shopType: row.shop_type },
    deviceId: row.device_id,
    terminalNo: row.terminal_no,
    plan:
      row.plan_code && row.plan_name && row.billing_cycle
        ? { code: row.plan_code, name: row.plan_name, billingCycle: row.billing_cycle, isTrial: row.sub_status === 'trial' }
        : null,
    periodEnd: row.period_end ? row.period_end.toISOString() : null,
    lockFrom: row.period_end ? computeLockFrom(row.period_end, await loadHolidays(db)).toISOString() : null,
    features: { ...NO_FEATURES, ...(row.features ?? {}) },
    limits: row.limits ?? { maxPosDevices: 1, maxStaff: 1, maxProducts: 20 },
    // Chế độ chợ (30 ngày) chỉ cho shop đã trả tiền — dùng thử luôn 7 ngày
    maxOfflineDays: OFFLINE_DAYS[row.offline_mode === 'market' && row.sub_status === 'active' ? 'market' : 'normal'],
  };
}
