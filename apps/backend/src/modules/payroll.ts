/**
 * Quản lý nhân viên: chấm công & tính lương (migration 026, gói có tính năng payroll — shop vừa / lớn).
 *
 * Cổng chủ shop (token chủ shop):
 * - GET  /portal/payroll/status                     gói có tính năng không, giới hạn số nhân viên
 * - GET/POST /portal/employees, PATCH /portal/employees/:id, POST /portal/employees/:id/pin
 * - GET  /portal/attendance?month=YYYY-MM           ca làm trong tháng
 * - POST /portal/attendance, PATCH/DELETE /portal/attendance/:id   chủ shop thêm / sửa công
 * - GET  /portal/payroll?month=YYYY-MM              bảng lương (tính trực tiếp, hoặc phiếu đã chốt)
 * - POST /portal/payroll/adjustments, DELETE /portal/payroll/adjustments/:id   thưởng / phạt / ứng lương
 * - POST /portal/payroll/close { month, employeeIds? }   chốt lương → phiếu lương (khoá sửa công tháng đó)
 * - POST /portal/payroll/reopen { month, employeeId }    mở lại phiếu chưa trả
 * - POST /portal/payslips/:id/paid { paid }
 *
 * Máy bán hàng (license): chấm công bằng PIN
 * - GET  /pos/attendance/employees                  nhân viên đang làm + ca đang mở
 * - POST /pos/attendance/punch { employeeId, pin }  vào ca nếu chưa vào, ra ca nếu đang trong ca
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { optionalPhone } from '../http/validate.js';
import { computePay, type PayResult } from '@pos/shared-types';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { withTenant, type Db } from '../db/pool.js';
import { HttpError, notFound, route } from '../http/errors.js';
import { requireOwner } from './portal.js';
import { authPos } from './pos.js';

export const portalPayrollRouter = Router();
export const posAttendanceRouter = Router();

portalPayrollRouter.use((req, res, next) => void requireOwner(req, res, next).catch(next));

const TZ = 'Asia/Ho_Chi_Minh';
const money = z.number().int().min(0).max(1_000_000_000);
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullish();
const monthParam = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng dạng YYYY-MM');
/** 'YYYY-MM' → ngày đầu tháng 'YYYY-MM-01'. */
const monthStart = (m: string) => `${m}-01`;

// ---------- Gói & giới hạn ----------

async function planOf(db: Db, tenantId: string): Promise<{ payroll: boolean; maxStaff: number }> {
  const r = await db.query<{ payroll: boolean | null; max_staff: number | null }>(
    `SELECT (p.features->>'payroll')::boolean AS payroll, (p.limits->>'maxStaff')::int AS max_staff
     FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id AND s.status <> 'cancelled' LEFT JOIN plans p ON p.id = s.plan_id
     WHERE t.id = $1`,
    [tenantId],
  );
  return { payroll: r.rows[0]?.payroll === true, maxStaff: r.rows[0]?.max_staff ?? 1 };
}

async function requirePayroll(db: Db, tenantId: string): Promise<{ maxStaff: number }> {
  const p = await planOf(db, tenantId);
  if (!p.payroll) throw new HttpError(403, 'Gói hiện tại chưa có chấm công & tính lương — nâng lên gói Nâng cao / Chuyên nghiệp');
  return p;
}

/** Giới hạn nhân viên của gói: tính số nhân viên đang làm (dùng chung khi tạo tài khoản thu ngân). */
export async function assertStaffLimit(db: Db, tenantId: string, table: 'employees' | 'cashiers'): Promise<void> {
  const { maxStaff } = await planOf(db, tenantId);
  const r =
    table === 'employees'
      ? await db.query<{ n: number }>('SELECT count(*)::int AS n FROM employees WHERE tenant_id = $1 AND is_active', [tenantId])
      : await db.query<{ n: number }>("SELECT count(*)::int AS n FROM tenant_users WHERE tenant_id = $1 AND role = 'cashier' AND is_active", [tenantId]);
  if (maxStaff <= 0) throw new HttpError(409, 'Gói hiện tại chỉ có 1 tài khoản chủ shop — nâng gói để thêm nhân viên');
  if (r.rows[0]!.n >= maxStaff) throw new HttpError(409, `Gói hiện tại cho tối đa ${maxStaff} nhân viên — nâng gói để thêm`);
}

/**
 * Thu ngân chỉ đăng nhập được khi nằm trong số tài khoản gói cho phép — shop hạ gói vẫn còn tài khoản cũ:
 * giữ N thu ngân đang mở tạo sớm nhất, các tài khoản sau bị chặn tới khi chủ shop nâng gói hoặc khoá bớt.
 */
export async function assertCashierWithinPlan(db: Db, tenantId: string, userId: string): Promise<void> {
  const { maxStaff } = await planOf(db, tenantId);
  const r = await db.query<{ id: string }>(
    "SELECT id FROM tenant_users WHERE tenant_id = $1 AND role = 'cashier' AND is_active ORDER BY created_at, id LIMIT $2",
    [tenantId, maxStaff],
  );
  if (!r.rows.some((u) => u.id === userId)) {
    throw new HttpError(
      403,
      maxStaff <= 0
        ? 'Gói hiện tại chỉ có 1 tài khoản chủ shop — thu ngân chưa đăng nhập được, chủ shop nâng gói để dùng'
        : `Gói hiện tại cho tối đa ${maxStaff} thu ngân — chủ shop nâng gói hoặc khoá bớt tài khoản`,
    );
  }
}

const tenantOf = (req: Request) => req.owner!.tenantId;

portalPayrollRouter.get(
  '/payroll/status',
  route(async (req, res) => {
    const out = await withTenant(tenantOf(req), async (db) => {
      const p = await planOf(db, tenantOf(req));
      const n = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM employees WHERE tenant_id = $1 AND is_active', [tenantOf(req)]);
      return { enabled: p.payroll, maxStaff: p.maxStaff, activeEmployees: n.rows[0]!.n };
    });
    res.json(out);
  }),
);

// ---------- Nhân viên ----------

const EMPLOYEE_SELECT = `SELECT e.id, e.name, e.phone, e.position, e.user_id AS "userId", u.email AS "userEmail",
  e.pay_type AS "payType", e.base_salary AS "baseSalary", e.rate, e.allowance, e.standard_days::float AS "standardDays",
  (e.pin_hash IS NOT NULL) AS "hasPin", e.start_date::text AS "startDate", e.is_active AS "isActive", e.note,
  e.created_at AS "createdAt"
  FROM employees e LEFT JOIN tenant_users u ON u.id = e.user_id`;

const employeeInput = z.object({
  name: z.string().trim().min(1, 'Nhập tên nhân viên').max(120),
  phone: optionalPhone,
  position: text(60),
  userId: z.uuid().nullish(),
  payType: z.enum(['monthly', 'daily', 'hourly']).default('monthly'),
  baseSalary: money.default(0),
  rate: money.default(0),
  allowance: money.default(0),
  standardDays: z.number().min(1).max(31).default(26),
  startDate: z.iso.date().nullish(),
  isActive: z.boolean().default(true),
  note: text(500),
});

async function assertOwnUser(db: Db, tenantId: string, userId: string | null | undefined) {
  if (!userId) return;
  const r = await db.query('SELECT 1 FROM tenant_users WHERE id = $1 AND tenant_id = $2', [userId, tenantId]);
  if (!r.rowCount) throw new HttpError(400, 'Tài khoản đăng nhập không thuộc cửa hàng này');
}

portalPayrollRouter.get(
  '/employees',
  route(async (req, res) => {
    const rows = await withTenant(tenantOf(req), async (db) => {
      await requirePayroll(db, tenantOf(req));
      return (await db.query(`${EMPLOYEE_SELECT} WHERE e.tenant_id = $1 ORDER BY e.is_active DESC, e.name`, [tenantOf(req)])).rows;
    });
    res.json(rows);
  }),
);

portalPayrollRouter.post(
  '/employees',
  route(async (req, res) => {
    const b = employeeInput.parse(req.body);
    const t = tenantOf(req);
    const row = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      if (b.isActive) await assertStaffLimit(db, t, 'employees');
      await assertOwnUser(db, t, b.userId);
      const r = await db.query<{ id: string }>(
        `INSERT INTO employees (tenant_id, name, phone, position, user_id, pay_type, base_salary, rate, allowance, standard_days, start_date, is_active, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
        [t, b.name, b.phone ?? null, b.position ?? null, b.userId ?? null, b.payType, b.baseSalary, b.rate, b.allowance, b.standardDays, b.startDate ?? null, b.isActive, b.note ?? null],
      );
      return (await db.query(`${EMPLOYEE_SELECT} WHERE e.id = $1`, [r.rows[0]!.id])).rows[0];
    }).catch(dupUser);
    res.status(201).json(row);
  }),
);

/** Một tài khoản chỉ gắn một nhân viên. */
function dupUser(e: unknown): never {
  if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'Tài khoản này đã gắn với nhân viên khác');
  throw e;
}

portalPayrollRouter.patch(
  '/employees/:id',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const sent = (k: string) => req.body && Object.prototype.hasOwnProperty.call(req.body, k);
    const b = employeeInput.partial().parse(req.body);
    const t = tenantOf(req);
    const row = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const cur = (await db.query<{ is_active: boolean }>('SELECT is_active FROM employees WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [id, t])).rows[0];
      if (!cur) throw notFound('Không tìm thấy nhân viên');
      if (b.isActive && !cur.is_active) await assertStaffLimit(db, t, 'employees');
      if (sent('userId')) await assertOwnUser(db, t, b.userId);
      const cols: [string, unknown][] = (
        [
          ['name', b.name],
          ['phone', sent('phone') ? (b.phone ?? null) : undefined],
          ['position', sent('position') ? (b.position ?? null) : undefined],
          ['user_id', sent('userId') ? (b.userId ?? null) : undefined],
          ['pay_type', sent('payType') ? b.payType : undefined],
          ['base_salary', sent('baseSalary') ? b.baseSalary : undefined],
          ['rate', sent('rate') ? b.rate : undefined],
          ['allowance', sent('allowance') ? b.allowance : undefined],
          ['standard_days', sent('standardDays') ? b.standardDays : undefined],
          ['start_date', sent('startDate') ? (b.startDate ?? null) : undefined],
          ['is_active', sent('isActive') ? b.isActive : undefined],
          ['note', sent('note') ? (b.note ?? null) : undefined],
        ] as [string, unknown][]
      ).filter(([, v]) => v !== undefined);
      if (cols.length) await db.query(`UPDATE employees SET ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map(([, v]) => v)]);
      // Nghỉ việc → đóng ca đang mở (nếu quên ra ca)
      if (b.isActive === false) await db.query('UPDATE attendance SET check_out = now() WHERE employee_id = $1 AND check_out IS NULL', [id]);
      return (await db.query(`${EMPLOYEE_SELECT} WHERE e.id = $1`, [id])).rows[0];
    }).catch(dupUser);
    res.json(row);
  }),
);

portalPayrollRouter.post(
  '/employees/:id/pin',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const { pin } = z.object({ pin: z.string().regex(/^\d{4,6}$/, 'PIN gồm 4–6 chữ số').nullable() }).parse(req.body);
    const t = tenantOf(req);
    await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const r = await db.query('UPDATE employees SET pin_hash = $3 WHERE id = $1 AND tenant_id = $2', [id, t, pin ? await hashPassword(pin) : null]);
      if (!r.rowCount) throw notFound('Không tìm thấy nhân viên');
    });
    pinFails.delete(id);
    res.json({ ok: true });
  }),
);

// ---------- Chấm công (chủ shop) ----------

const ATTENDANCE_SELECT = `SELECT a.id, a.employee_id AS "employeeId", e.name AS "employeeName", a.check_in AS "checkIn", a.check_out AS "checkOut",
  (a.check_in AT TIME ZONE '${TZ}')::date::text AS day,
  CASE WHEN a.check_out IS NULL THEN NULL ELSE round(extract(epoch FROM a.check_out - a.check_in) / 60)::int END AS minutes,
  a.source, a.device_name AS "deviceName", a.note
  FROM attendance a JOIN employees e ON e.id = a.employee_id`;

/** Ca trong tháng (theo ngày vào ca, giờ Việt Nam). */
const IN_MONTH = `a.check_in >= ($2::date::timestamp AT TIME ZONE '${TZ}') AND a.check_in < (($2::date + interval '1 month')::timestamp AT TIME ZONE '${TZ}')`;

/** Tháng của ca đã chốt lương → không cho sửa công. */
async function assertNotClosed(db: Db, employeeId: string, at: Date | string) {
  const r = await db.query(
    `SELECT 1 FROM payslips WHERE employee_id = $1 AND month = date_trunc('month', ($2::timestamptz AT TIME ZONE '${TZ}'))::date`,
    [employeeId, at],
  );
  if (r.rowCount) throw new HttpError(409, 'Tháng này đã chốt lương — mở lại phiếu lương trước khi sửa công');
}

portalPayrollRouter.get(
  '/attendance',
  route(async (req, res) => {
    const month = monthParam.parse(req.query['month']);
    const t = tenantOf(req);
    const rows = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      return (await db.query(`${ATTENDANCE_SELECT} WHERE a.tenant_id = $1 AND ${IN_MONTH} ORDER BY a.check_in DESC`, [t, monthStart(month)])).rows;
    });
    res.json(rows);
  }),
);

const shiftInput = z
  .object({
    employeeId: z.uuid(),
    checkIn: z.iso.datetime({ offset: true }),
    checkOut: z.iso.datetime({ offset: true }).nullish(),
    note: text(300),
  })
  .refine((b) => !b.checkOut || Date.parse(b.checkOut) > Date.parse(b.checkIn), { message: 'Giờ ra ca phải sau giờ vào ca', path: ['checkOut'] })
  .refine((b) => !b.checkOut || Date.parse(b.checkOut) - Date.parse(b.checkIn) <= 24 * 3_600_000, { message: 'Một ca tối đa 24 giờ', path: ['checkOut'] });

async function ownEmployee(db: Db, tenantId: string, id: string) {
  const r = await db.query('SELECT 1 FROM employees WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!r.rowCount) throw notFound('Không tìm thấy nhân viên');
}

/** Ca đang mở trùng nhân viên → báo dễ hiểu thay vì lỗi ràng buộc. */
function openShiftDup(e: unknown): never {
  if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'Nhân viên đang có ca chưa ra — ra ca trước khi thêm ca mới');
  throw e;
}

portalPayrollRouter.post(
  '/attendance',
  route(async (req, res) => {
    const b = shiftInput.parse(req.body);
    const t = tenantOf(req);
    const row = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      await ownEmployee(db, t, b.employeeId);
      await assertNotClosed(db, b.employeeId, b.checkIn);
      const r = await db.query<{ id: string }>(
        "INSERT INTO attendance (tenant_id, employee_id, check_in, check_out, source, note) VALUES ($1, $2, $3, $4, 'manual', $5) RETURNING id",
        [t, b.employeeId, b.checkIn, b.checkOut ?? null, b.note ?? null],
      );
      return (await db.query(`${ATTENDANCE_SELECT} WHERE a.id = $1`, [r.rows[0]!.id])).rows[0];
    }).catch(openShiftDup);
    res.status(201).json(row);
  }),
);

portalPayrollRouter.patch(
  '/attendance/:id',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const t = tenantOf(req);
    const row = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const cur = (await db.query<{ employee_id: string; check_in: Date; check_out: Date | null; note: string | null }>(
        'SELECT employee_id, check_in, check_out, note FROM attendance WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
        [id, t],
      )).rows[0];
      if (!cur) throw notFound('Không tìm thấy ca làm');
      const b = shiftInput.parse({
        employeeId: cur.employee_id,
        checkIn: req.body?.checkIn ?? cur.check_in.toISOString(),
        checkOut: req.body && 'checkOut' in req.body ? req.body.checkOut : cur.check_out?.toISOString() ?? null,
        note: req.body && 'note' in req.body ? req.body.note : cur.note,
      });
      await assertNotClosed(db, cur.employee_id, cur.check_in);
      await assertNotClosed(db, cur.employee_id, b.checkIn);
      await db.query('UPDATE attendance SET check_in = $2, check_out = $3, note = $4 WHERE id = $1', [id, b.checkIn, b.checkOut ?? null, b.note ?? null]);
      return (await db.query(`${ATTENDANCE_SELECT} WHERE a.id = $1`, [id])).rows[0];
    }).catch(openShiftDup);
    res.json(row);
  }),
);

portalPayrollRouter.delete(
  '/attendance/:id',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const t = tenantOf(req);
    await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const cur = (await db.query<{ employee_id: string; check_in: Date }>('SELECT employee_id, check_in FROM attendance WHERE id = $1 AND tenant_id = $2', [id, t])).rows[0];
      if (!cur) throw notFound('Không tìm thấy ca làm');
      await assertNotClosed(db, cur.employee_id, cur.check_in);
      await db.query('DELETE FROM attendance WHERE id = $1', [id]);
    });
    res.json({ ok: true });
  }),
);

// ---------- Bảng lương ----------

interface EmployeeRow {
  id: string;
  name: string;
  position: string | null;
  pay_type: 'monthly' | 'daily' | 'hourly';
  base_salary: string | number;
  rate: string | number;
  allowance: string | number;
  standard_days: string | number;
  is_active: boolean;
}

export interface PayrollRow {
  employeeId: string;
  name: string;
  position: string | null;
  payType: 'monthly' | 'daily' | 'hourly';
  pay: PayResult;
  /** Ca chưa ra ca trong tháng (chưa tính lương). */
  openShifts: number;
  adjustments: { id: string; kind: 'bonus' | 'deduction' | 'advance'; amount: number; note: string | null; createdAt: string }[];
  payslip: { id: string; status: 'closed' | 'paid'; closedAt: string; paidAt: string | null } | null;
}

/** Tính bảng lương một tháng: phiếu đã chốt lấy số liệu đã chụp, chưa chốt thì tính trực tiếp từ công + mức lương hiện tại. */
async function payrollFor(db: Db, tenantId: string, month: string, onlyIds?: string[]): Promise<PayrollRow[]> {
  const start = monthStart(month);
  const emps = (
    await db.query<EmployeeRow>(
      `SELECT id, name, position, pay_type, base_salary, rate, allowance, standard_days, is_active FROM employees e
       WHERE tenant_id = $1 AND (is_active OR EXISTS (SELECT 1 FROM attendance a WHERE a.employee_id = e.id AND ${IN_MONTH})
         OR EXISTS (SELECT 1 FROM payslips p WHERE p.employee_id = e.id AND p.month = $2::date))
       ORDER BY name`,
      [tenantId, start],
    )
  ).rows.filter((e) => !onlyIds || onlyIds.includes(e.id));
  const shifts = (
    await db.query<{ employee_id: string; day: string; minutes: number | null }>(
      `SELECT a.employee_id, (a.check_in AT TIME ZONE '${TZ}')::date::text AS day,
              CASE WHEN a.check_out IS NULL THEN NULL ELSE round(extract(epoch FROM a.check_out - a.check_in) / 60)::int END AS minutes
       FROM attendance a WHERE a.tenant_id = $1 AND ${IN_MONTH}`,
      [tenantId, start],
    )
  ).rows;
  const adjs = (
    await db.query<{ id: string; employee_id: string; kind: 'bonus' | 'deduction' | 'advance'; amount: string; note: string | null; created_at: Date }>(
      'SELECT id, employee_id, kind, amount, note, created_at FROM payroll_adjustments WHERE tenant_id = $1 AND month = $2::date ORDER BY created_at',
      [tenantId, start],
    )
  ).rows;
  const slips = (
    await db.query<{ id: string; employee_id: string; data: PayResult; status: 'closed' | 'paid'; closed_at: Date; paid_at: Date | null }>(
      'SELECT id, employee_id, data, status, closed_at, paid_at FROM payslips WHERE tenant_id = $1 AND month = $2::date',
      [tenantId, start],
    )
  ).rows;

  return emps.map((e) => {
    const mine = shifts.filter((s) => s.employee_id === e.id);
    const myAdj = adjs.filter((a) => a.employee_id === e.id);
    const sum = (k: string) => myAdj.filter((a) => a.kind === k).reduce((s, a) => s + Number(a.amount), 0);
    const slip = slips.find((s) => s.employee_id === e.id);
    const pay =
      slip?.data ??
      computePay(
        { payType: e.pay_type, baseSalary: Number(e.base_salary), rate: Number(e.rate), allowance: Number(e.allowance), standardDays: Number(e.standard_days) },
        mine.filter((s) => s.minutes !== null).map((s) => ({ day: s.day, minutes: s.minutes! })),
        { bonus: sum('bonus'), deduction: sum('deduction'), advance: sum('advance') },
      );
    return {
      employeeId: e.id,
      name: e.name,
      position: e.position,
      payType: e.pay_type,
      pay,
      openShifts: mine.filter((s) => s.minutes === null).length,
      adjustments: myAdj.map((a) => ({ id: a.id, kind: a.kind, amount: Number(a.amount), note: a.note, createdAt: a.created_at.toISOString() })),
      payslip: slip ? { id: slip.id, status: slip.status, closedAt: slip.closed_at.toISOString(), paidAt: slip.paid_at?.toISOString() ?? null } : null,
    };
  });
}

portalPayrollRouter.get(
  '/payroll',
  route(async (req, res) => {
    const month = monthParam.parse(req.query['month']);
    const t = tenantOf(req);
    const rows = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      return payrollFor(db, t, month);
    });
    res.json({ month, rows, total: rows.reduce((s, r) => s + r.pay.total, 0) });
  }),
);

async function assertMonthOpen(db: Db, employeeId: string, month: string) {
  const r = await db.query('SELECT 1 FROM payslips WHERE employee_id = $1 AND month = $2::date', [employeeId, monthStart(month)]);
  if (r.rowCount) throw new HttpError(409, 'Tháng này đã chốt lương — mở lại phiếu lương trước khi sửa');
}

portalPayrollRouter.post(
  '/payroll/adjustments',
  route(async (req, res) => {
    const b = z
      .object({
        employeeId: z.uuid(),
        month: monthParam,
        kind: z.enum(['bonus', 'deduction', 'advance']),
        amount: money.refine((n) => n > 0, 'Số tiền phải lớn hơn 0'),
        note: text(300),
      })
      .parse(req.body);
    const t = tenantOf(req);
    const out = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      await ownEmployee(db, t, b.employeeId);
      await assertMonthOpen(db, b.employeeId, b.month);
      const r = await db.query<{ id: string }>(
        'INSERT INTO payroll_adjustments (tenant_id, employee_id, month, kind, amount, note) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [t, b.employeeId, monthStart(b.month), b.kind, b.amount, b.note ?? null],
      );
      return { id: r.rows[0]!.id };
    });
    res.status(201).json(out);
  }),
);

portalPayrollRouter.delete(
  '/payroll/adjustments/:id',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const t = tenantOf(req);
    await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const a = (
        await db.query<{ employee_id: string; month: string }>(
          "SELECT employee_id, to_char(month, 'YYYY-MM') AS month FROM payroll_adjustments WHERE id = $1 AND tenant_id = $2",
          [id, t],
        )
      ).rows[0];
      if (!a) throw notFound('Không tìm thấy khoản thưởng / phạt');
      await assertMonthOpen(db, a.employee_id, a.month);
      await db.query('DELETE FROM payroll_adjustments WHERE id = $1', [id]);
    });
    res.json({ ok: true });
  }),
);

portalPayrollRouter.post(
  '/payroll/close',
  route(async (req, res) => {
    const b = z.object({ month: monthParam, employeeIds: z.array(z.uuid()).min(1).max(500).optional() }).parse(req.body);
    const t = tenantOf(req);
    const out = await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const rows = (await payrollFor(db, t, b.month, b.employeeIds)).filter((r) => !r.payslip);
      const open = rows.filter((r) => r.openShifts > 0);
      if (open.length) throw new HttpError(409, `Còn ca chưa ra ca: ${open.map((r) => r.name).join(', ')} — sửa giờ ra ca trước khi chốt`);
      for (const r of rows) {
        await db.query('INSERT INTO payslips (tenant_id, employee_id, month, data, total) VALUES ($1, $2, $3, $4, $5)', [
          t,
          r.employeeId,
          monthStart(b.month),
          JSON.stringify(r.pay),
          r.pay.total,
        ]);
      }
      return { closed: rows.length };
    });
    res.status(201).json(out);
  }),
);

portalPayrollRouter.post(
  '/payroll/reopen',
  route(async (req, res) => {
    const b = z.object({ month: monthParam, employeeId: z.uuid() }).parse(req.body);
    const t = tenantOf(req);
    await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const r = await db.query<{ status: string }>('SELECT status FROM payslips WHERE tenant_id = $1 AND employee_id = $2 AND month = $3::date', [
        t,
        b.employeeId,
        monthStart(b.month),
      ]);
      if (!r.rows[0]) throw notFound('Tháng này chưa chốt lương');
      if (r.rows[0].status === 'paid') throw new HttpError(409, 'Phiếu lương đã trả — bỏ đánh dấu đã trả trước khi mở lại');
      await db.query('DELETE FROM payslips WHERE tenant_id = $1 AND employee_id = $2 AND month = $3::date', [t, b.employeeId, monthStart(b.month)]);
    });
    res.json({ ok: true });
  }),
);

portalPayrollRouter.post(
  '/payslips/:id/paid',
  route(async (req, res) => {
    const id = z.uuid().parse(req.params['id']);
    const { paid } = z.object({ paid: z.boolean() }).parse(req.body);
    const t = tenantOf(req);
    await withTenant(t, async (db) => {
      await requirePayroll(db, t);
      const r = await db.query(
        `UPDATE payslips SET status = $3, paid_at = CASE WHEN $3 = 'paid' THEN now() ELSE NULL END WHERE id = $1 AND tenant_id = $2`,
        [id, t, paid ? 'paid' : 'closed'],
      );
      if (!r.rowCount) throw notFound('Không tìm thấy phiếu lương');
    });
    res.json({ ok: true });
  }),
);

// ---------- Máy bán hàng: chấm công bằng PIN ----------

/** Sai PIN nhiều lần → khoá nhân viên đó vài phút (chống dò PIN 4 số). */
const pinFails = new Map<string, { count: number; until: number }>();
const MAX_PIN_FAILS = 5;
const PIN_LOCK_MS = 5 * 60_000;

async function posClaims(req: Request) {
  const header = req.headers.authorization ?? '';
  return authPos(header.startsWith('Bearer ') ? header.slice(7) : '', req.headers['x-device-id']);
}

posAttendanceRouter.get(
  '/attendance/employees',
  route(async (req, res) => {
    const c = await posClaims(req);
    const rows = await withTenant(c.tenant.id, async (db) => {
      await requirePayroll(db, c.tenant.id);
      return (
        await db.query(
          `SELECT e.id, e.name, e.position, (e.pin_hash IS NOT NULL) AS "hasPin", a.check_in AS "openSince"
           FROM employees e LEFT JOIN attendance a ON a.employee_id = e.id AND a.check_out IS NULL
           WHERE e.tenant_id = $1 AND e.is_active ORDER BY e.name`,
          [c.tenant.id],
        )
      ).rows;
    });
    res.json(rows);
  }),
);

posAttendanceRouter.post(
  '/attendance/punch',
  route(async (req, res) => {
    const c = await posClaims(req);
    const b = z.object({ employeeId: z.uuid(), pin: z.string().regex(/^\d{4,6}$/, 'PIN gồm 4–6 chữ số'), deviceName: z.string().trim().max(60).optional() }).parse(req.body);
    const f = pinFails.get(b.employeeId);
    if (f && f.count >= MAX_PIN_FAILS && f.until > Date.now()) throw new HttpError(429, 'Nhập sai PIN quá nhiều lần — thử lại sau 5 phút');
    const out = await withTenant(c.tenant.id, async (db) => {
      await requirePayroll(db, c.tenant.id);
      const e = (
        await db.query<{ name: string; pin_hash: string | null }>('SELECT name, pin_hash FROM employees WHERE id = $1 AND tenant_id = $2 AND is_active', [
          b.employeeId,
          c.tenant.id,
        ])
      ).rows[0];
      if (!e) throw notFound('Không tìm thấy nhân viên');
      if (!e.pin_hash) throw new HttpError(409, 'Nhân viên chưa có PIN — chủ shop đặt PIN ở Cổng chủ cửa hàng');
      if (!(await verifyPassword(b.pin, e.pin_hash))) {
        const cur = f && f.until > Date.now() ? f.count : 0;
        pinFails.set(b.employeeId, { count: cur + 1, until: Date.now() + PIN_LOCK_MS });
        throw new HttpError(401, 'PIN không đúng');
      }
      pinFails.delete(b.employeeId);
      const open = (await db.query<{ id: string; check_in: Date }>('SELECT id, check_in FROM attendance WHERE employee_id = $1 AND check_out IS NULL FOR UPDATE', [b.employeeId])).rows[0];
      if (open) {
        // Quên ra ca > 24 giờ: đóng ca ở mốc 24 giờ, rồi mở ca mới
        const tooLong = Date.now() - open.check_in.getTime() > 24 * 3_600_000;
        await db.query(`UPDATE attendance SET check_out = ${tooLong ? "check_in + interval '24 hours'" : 'now()'}${tooLong ? ", note = coalesce(note || ' · ', '') || 'Quên ra ca — tự đóng sau 24 giờ'" : ''} WHERE id = $1`, [open.id]);
        if (!tooLong) {
          const r = (await db.query<{ minutes: number }>('SELECT round(extract(epoch FROM check_out - check_in) / 60)::int AS minutes FROM attendance WHERE id = $1', [open.id])).rows[0]!;
          return { action: 'out' as const, name: e.name, at: new Date().toISOString(), minutes: r.minutes };
        }
      }
      await db.query("INSERT INTO attendance (tenant_id, employee_id, check_in, source, device_name) VALUES ($1, $2, now(), 'pos', $3)", [
        c.tenant.id,
        b.employeeId,
        b.deviceName ?? null,
      ]);
      return { action: 'in' as const, name: e.name, at: new Date().toISOString(), minutes: 0 };
    });
    res.json(out);
  }),
);
