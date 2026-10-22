'use server';

import { revalidatePath } from 'next/cache';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { BackendError, toActionError, type ActionResult } from '@/lib/backend';
import { clientIpHeader } from '@/lib/client-ip';
import { OWNER_COOKIE, portalBackend } from '@/lib/portal';

export async function portalLogin(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const email = String(form.get('email') ?? '');
  let home = '/portal';
  try {
    const r = await portalBackend<{ token: string; user: { role: string; mustChangePassword: boolean } }>('/portal/auth/login', {
      method: 'POST',
      auth: false,
      headers: await clientIpHeader(),
      body: { email, password: String(form.get('password') ?? '') },
    });
    home = r.user.mustChangePassword ? '/portal/password' : r.user.role === 'owner' ? '/portal' : '/portal/download';
    (await cookies()).set(OWNER_COOKIE, r.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/portal',
      maxAge: 12 * 60 * 60,
    });
  } catch (err) {
    if (err instanceof BackendError) return { ...toActionError(err), ok: false, error: err.status === 400 ? 'Nhập email và mật khẩu hợp lệ' : err.message, values: { email } };
    throw err;
  }
  redirect(home);
}

export async function portalLogout(): Promise<void> {
  (await cookies()).delete({ name: OWNER_COOKIE, path: '/portal' });
  redirect('/portal/login');
}

export async function changeOwnerPassword(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const current = String(form.get('current') ?? '');
  const next = String(form.get('next') ?? '');
  if (next !== String(form.get('confirm') ?? ''))
    return { ok: false, error: 'Hai lần nhập mật khẩu mới không khớp', fields: { confirm: 'Không khớp với mật khẩu mới' } };
  try {
    await portalBackend('/portal/password', { method: 'POST', body: { current, next } });
  } catch (err) {
    if (err instanceof BackendError) return { ...toActionError(err), ok: false, error: err.issues?.[0]?.message ?? err.message };
    throw err;
  }
  return { ok: true, message: 'Đã đổi mật khẩu' };
}

// ---------- Nhân viên thu ngân (app bán hàng) ----------

type StaffDone<T = object> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

async function staffCall<T extends object>(path: string, body: unknown): Promise<StaffDone<T>> {
  try {
    const out = await portalBackend<T>(path, { method: 'POST', body });
    revalidatePath('/portal/staff');
    return { ok: true, ...out };
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
}

export async function createStaff(email: string, name: string, phone: string) {
  return staffCall<{ email: string; password: string }>('/portal/staff', { email, name, phone: phone || null });
}

export async function resetStaffPassword(id: string) {
  return staffCall<{ password: string }>(`/portal/staff/${encodeURIComponent(id)}/reset-password`, {});
}

export async function setStaffActive(id: string, active: boolean) {
  return staffCall(`/portal/staff/${encodeURIComponent(id)}/active`, { active });
}

// ---------- Chấm công & tính lương (modules/payroll.ts) ----------

type PayDone<T> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

async function payrollCall<T extends object>(path: string, method: string, body: unknown): Promise<PayDone<T>> {
  try {
    const out = await portalBackend<T>(path, { method, body });
    for (const p of ['/portal/staff', '/portal/attendance', '/portal/payroll']) revalidatePath(p);
    return { ok: true, ...out };
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
}

export interface EmployeeInput {
  name: string;
  phone: string | null;
  position: string | null;
  userId: string | null;
  payType: 'monthly' | 'daily' | 'hourly';
  baseSalary: number;
  rate: number;
  allowance: number;
  standardDays: number;
  startDate: string | null;
  isActive: boolean;
  note: string | null;
}

export async function saveEmployee(id: string | null, input: EmployeeInput) {
  return payrollCall<{ id: string }>(id ? `/portal/employees/${encodeURIComponent(id)}` : '/portal/employees', id ? 'PATCH' : 'POST', input);
}

export async function setEmployeePin(id: string, pin: string | null) {
  return payrollCall(`/portal/employees/${encodeURIComponent(id)}/pin`, 'POST', { pin });
}

export async function savePayrollSettings(input: {
  hours: { start: string; end: string } | null;
  workDays: number[];
  lateGraceMinutes: number;
  otPercent: number;
}) {
  return payrollCall('/portal/payroll/settings', 'PUT', input);
}

/** Duyệt / không duyệt đi trễ. */
export async function reviewLate(id: string, approve: boolean) {
  return payrollCall(`/portal/attendance/${encodeURIComponent(id)}/late`, 'POST', { approve });
}

export async function saveShift(
  id: string | null,
  input: { employeeId: string; checkIn: string; checkOut: string | null; kind: 'regular' | 'overtime'; note: string | null },
) {
  return payrollCall<{ id: string }>(id ? `/portal/attendance/${encodeURIComponent(id)}` : '/portal/attendance', id ? 'PATCH' : 'POST', input);
}

export async function deleteShift(id: string) {
  return payrollCall(`/portal/attendance/${encodeURIComponent(id)}`, 'DELETE', undefined);
}

export async function addAdjustment(input: { employeeId: string; month: string; kind: 'bonus' | 'deduction' | 'advance'; amount: number; note: string | null }) {
  return payrollCall<{ id: string }>('/portal/payroll/adjustments', 'POST', input);
}

export async function deleteAdjustment(id: string) {
  return payrollCall(`/portal/payroll/adjustments/${encodeURIComponent(id)}`, 'DELETE', undefined);
}

export async function closePayroll(month: string, employeeIds?: string[]) {
  return payrollCall<{ closed: number }>('/portal/payroll/close', 'POST', { month, ...(employeeIds ? { employeeIds } : {}) });
}

export async function reopenPayslip(month: string, employeeId: string) {
  return payrollCall('/portal/payroll/reopen', 'POST', { month, employeeId });
}

export async function setPayslipPaid(id: string, paid: boolean) {
  return payrollCall(`/portal/payslips/${encodeURIComponent(id)}/paid`, 'POST', { paid });
}

// ---------- Hỗ trợ: báo cáo sự cố (modules/incidents.ts) ----------

export interface IncidentInput {
  category: string;
  severity: 'low' | 'normal' | 'urgent';
  description: string;
  contactName: string | null;
  contactPhone: string | null;
  context: Record<string, unknown>;
}

export async function reportIncident(input: IncidentInput): Promise<{ ok: true; code: string } | { ok: false; error: string; fields?: Record<string, string> }> {
  try {
    const r = await portalBackend<{ code: string }>('/portal/incidents', { method: 'POST', body: input });
    revalidatePath('/portal/support');
    return { ok: true, code: r.code };
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
}

// ---------- Mạng cửa hàng: thu ngân chỉ đăng nhập ở các mạng này ----------

export async function addNetwork(ip: string, label: string) {
  return payrollCall<{ id: string; ip: string }>('/portal/networks', 'POST', { ip, label: label || undefined });
}

export async function removeNetwork(id: string) {
  return payrollCall(`/portal/networks/${encodeURIComponent(id)}`, 'DELETE', undefined);
}

// ---------- Duyệt phiếu thu chi thu ngân lập ----------

export async function reviewCashEntry(id: string, approve: boolean, note?: string) {
  try {
    await portalBackend(`/portal/cash-entries/${encodeURIComponent(id)}/review`, { method: 'POST', body: { approve, note } });
    revalidatePath('/portal/cashbook');
    return { ok: true as const };
  } catch (err) {
    const e = toActionError(err);
    return { ok: false as const, error: e.ok ? 'Lỗi' : e.error };
  }
}
