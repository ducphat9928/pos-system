'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { backend, backendList, BackendError, formValues, TOKEN_COOKIE, toActionError, type ActionResult } from '@/lib/backend';
import { clientIpHeader } from '@/lib/client-ip';
import type { AdminUser, BankBillingMode, Plan, Tenant } from '@/lib/types';

// ---------- Đăng nhập ----------

export async function login(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let role: AdminUser['role'];
  try {
    const { token, user } = await backend<{ token: string; user: AdminUser }>('/admin/auth/login', {
      method: 'POST',
      auth: false,
      headers: await clientIpHeader(),
      body: { email: String(form.get('email') ?? ''), password: String(form.get('password') ?? '') },
    });
    (await cookies()).set(TOKEN_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 12 * 60 * 60, // khớp hạn JWT của backend
    });
    role = user.role;
  } catch (err) {
    const email = String(form.get('email') ?? '');
    if (err instanceof BackendError && err.status === 400) {
      const e = toActionError(err, { email });
      return { ...e, ok: false, error: 'Nhập email và mật khẩu hợp lệ' };
    }
    return toActionError(err, { email });
  }
  // Kỹ thuật viên dùng giao diện điện thoại /tech
  redirect(role === 'technician' ? '/tech' : '/admin/overview');
}

export async function logout(): Promise<void> {
  (await cookies()).delete(TOKEN_COOKIE);
  redirect('/login');
}

// ---------- Cửa hàng ----------

/** Chuyển FormData của form shop → body API (chuỗi rỗng = bỏ trống). */
function tenantBody(form: FormData) {
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === 'string' ? v.trim() : undefined;
  };
  return {
    code: text('code'),
    name: text('name'),
    ownerName: text('ownerName') || null,
    phone: text('phone') || null,
    email: text('email') || null,
    address: text('address') || null,
    province: text('province') || null,
    note: text('note') || null,
    tags: (text('tags') ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    // Khối loại hình / quy mô / gói / thiết bị (ShopSetupFields) — chỉ gửi khi form có khối này
    ...(form.has('shopType')
      ? {
          shopType: text('shopType'),
          shopScale: text('shopScale'),
          preferredPlanId: text('preferredPlanId') || null,
          hardwareQuote: JSON.parse(text('hardwareQuote') || 'null'),
        }
      : {}),
  };
}

export async function createTenant(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  let id: string;
  try {
    id = (await backend<Tenant>('/admin/tenants', { method: 'POST', body: tenantBody(form) })).id;
  } catch (err) {
    return toActionError(err, formValues(form));
  }
  revalidatePath('/admin/tenants');
  redirect(`/admin/tenants/${id}?created=1`);
}

export async function updateTenant(id: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    const status = form.get('status');
    const offlineMode = form.get('offlineMode');
    await backend<Tenant>(`/admin/tenants/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: {
        ...tenantBody(form),
        ...(typeof status === 'string' && status ? { status } : {}),
        ...(offlineMode === 'normal' || offlineMode === 'market' ? { offlineMode } : {}),
      },
    });
  } catch (err) {
    return toActionError(err, formValues(form));
  }
  revalidatePath('/admin/tenants');
  revalidatePath(`/admin/tenants/${id}`);
  return { ok: true, message: 'Đã lưu thông tin cửa hàng' };
}

// ---------- Kích hoạt máy POS ----------

/** Cấp mã mới — mã chỉ trả về một lần (backend chỉ lưu bản băm). */
export async function createActivationCode(
  tenantId: string,
): Promise<{ ok: true; code: string; expiresAt: string } | { ok: false; error: string; fields?: Record<string, string> }> {
  try {
    const r = await backend<{ code: string; expiresAt: string }>(`/admin/tenants/${encodeURIComponent(tenantId)}/activation-codes`, {
      method: 'POST',
    });
    revalidatePath(`/admin/tenants/${tenantId}`);
    return { ok: true, ...r };
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
}

export async function revokeActivationCode(tenantId: string, codeId: string): Promise<ActionResult> {
  try {
    await backend(`/admin/activation-codes/${encodeURIComponent(codeId)}/revoke`, { method: 'POST' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  return { ok: true, message: 'Đã huỷ mã kích hoạt' };
}

export async function revokeInstallation(tenantId: string, installationId: string): Promise<ActionResult> {
  try {
    await backend(`/admin/installations/${encodeURIComponent(installationId)}/revoke`, { method: 'POST' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  revalidatePath('/admin/tenants');
  return { ok: true, message: 'Đã thu hồi máy POS' };
}

// ---------- Hoá đơn cước ----------

/** Đăng ký / đổi gói → tạo hoá đơn, chuyển sang trang hoá đơn để thu tiền. */
export async function subscribeTenant(tenantId: string, planId: string, billingCycle: string): Promise<ActionResult> {
  let invoiceId: string;
  try {
    invoiceId = (
      await backend<{ id: string }>(`/admin/tenants/${encodeURIComponent(tenantId)}/subscription`, {
        method: 'POST',
        body: { planId, billingCycle },
      })
    ).id;
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  revalidatePath('/admin/invoices');
  redirect(`/admin/invoices/${invoiceId}`);
}

export async function recordInvoicePayment(invoiceId: string, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const amount = Number(String(form.get('amount') ?? '').replace(/\D/g, ''));
  try {
    await backend(`/admin/invoices/${encodeURIComponent(invoiceId)}/payments`, {
      method: 'POST',
      body: { method: String(form.get('method') ?? 'cash'), amount, note: String(form.get('note') ?? '').trim() || undefined },
    });
  } catch (err) {
    return toActionError(err, formValues(form));
  }
  revalidatePath(`/admin/invoices/${invoiceId}`);
  revalidatePath('/admin/invoices');
  return { ok: true, message: 'Đã ghi nhận tiền' };
}

export async function voidInvoice(invoiceId: string): Promise<ActionResult> {
  try {
    await backend(`/admin/invoices/${encodeURIComponent(invoiceId)}/void`, { method: 'POST' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/invoices/${invoiceId}`);
  revalidatePath('/admin/invoices');
  return { ok: true, message: 'Đã huỷ hoá đơn' };
}

export async function matchBankTransaction(txnId: string, target: { invoiceId: string } | { ignore: true }): Promise<ActionResult> {
  try {
    await backend(`/admin/bank-transactions/${encodeURIComponent(txnId)}/match`, { method: 'POST', body: target });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath('/admin/reconcile');
  revalidatePath('/admin/invoices');
  return { ok: true, message: 'invoiceId' in target ? 'Đã gán giao dịch vào hoá đơn' : 'Đã bỏ qua giao dịch' };
}

// ---------- Kỳ nghỉ & mở khoá khẩn cấp ----------

export async function createHoliday(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  try {
    await backend('/admin/holidays', {
      method: 'POST',
      body: { name: String(form.get('name') ?? '').trim(), startsOn: String(form.get('startsOn') ?? ''), endsOn: String(form.get('endsOn') ?? '') },
    });
  } catch (err) {
    return toActionError(err, formValues(form));
  }
  revalidatePath('/admin/holidays');
  revalidatePath('/admin/tenants');
  return { ok: true, message: 'Đã thêm kỳ nghỉ — trạng thái các shop đã được tính lại' };
}

export async function deleteHoliday(id: string): Promise<ActionResult> {
  try {
    await backend(`/admin/holidays/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath('/admin/holidays');
  revalidatePath('/admin/tenants');
  return { ok: true, message: 'Đã xoá kỳ nghỉ' };
}

export async function setHolidayDisabled(id: string, disabled: boolean): Promise<ActionResult> {
  try {
    await backend(`/admin/holidays/${encodeURIComponent(id)}`, { method: 'PATCH', body: { disabled } });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath('/admin/holidays');
  revalidatePath('/admin/tenants');
  return { ok: true, message: disabled ? 'Đã tắt kỳ nghỉ' : 'Đã bật lại kỳ nghỉ' };
}

export async function syncVnHolidays(): Promise<ActionResult> {
  let added: number;
  try {
    ({ added } = await backend<{ added: number }>('/admin/holidays/sync-vn', { method: 'POST' }));
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath('/admin/holidays');
  revalidatePath('/admin/tenants');
  return { ok: true, message: added ? `Đã thêm ${added} kỳ nghỉ lễ` : 'Lễ năm nay và năm sau đã có đủ' };
}

export async function issueEmergencyUnlock(tenantId: string): Promise<{ ok: true; token: string; expiresAt: string } | { ok: false; error: string; fields?: Record<string, string> }> {
  try {
    const r = await backend<{ token: string; expiresAt: string }>(`/admin/tenants/${encodeURIComponent(tenantId)}/emergency-unlock`, { method: 'POST' });
    return { ok: true, ...r };
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
}

// ---------- Webhook ngân hàng của shop ----------

/** Địa chỉ backend mà SePay gọi tới (tên miền public khi lên VPS). */
const PUBLIC_BACKEND_URL = (process.env['PUBLIC_BACKEND_URL'] || process.env['BACKEND_URL'] || 'http://localhost:4000').replace(/\/+$/, '');

export async function issueShopBankWebhook(tenantId: string): Promise<{ ok: true; apiKey: string; url: string } | { ok: false; error: string; fields?: Record<string, string> }> {
  try {
    const r = await backend<{ apiKey: string; path: string }>(`/admin/tenants/${encodeURIComponent(tenantId)}/bank-webhook`, { method: 'POST' });
    revalidatePath(`/admin/tenants/${tenantId}`);
    return { ok: true, apiKey: r.apiKey, url: PUBLIC_BACKEND_URL + r.path };
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
}

/** Nhận tiền vào qua thông báo app MB Bank trên máy Android của shop (thay SePay). */
export async function switchToAndroidBankSource(tenantId: string): Promise<ActionResult> {
  try {
    await backend(`/admin/tenants/${encodeURIComponent(tenantId)}/bank-webhook/android`, { method: 'POST' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  return { ok: true, message: 'Đã chuyển sang nhận tiền qua máy Android (thông báo MB)' };
}

export async function disableShopBankWebhook(tenantId: string): Promise<ActionResult> {
  try {
    await backend(`/admin/tenants/${encodeURIComponent(tenantId)}/bank-webhook`, { method: 'DELETE' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  return { ok: true, message: 'Đã tắt webhook ngân hàng' };
}

export async function setShopBankBilling(tenantId: string, input: { mode: BankBillingMode; monthlyFee: number; perUseFee: number }): Promise<ActionResult> {
  try {
    await backend(`/admin/tenants/${encodeURIComponent(tenantId)}/bank-billing`, { method: 'PUT', body: input });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  return { ok: true, message: 'Đã lưu cách thu phí' };
}

/** Lượt tiền vào của shop theo ngày / tuần / tháng (thẻ trong trang shop). */
export async function getTenantBankUsage(
  tenantId: string,
  group: 'day' | 'week' | 'month',
  from: string,
  to: string,
): Promise<{ ok: true; points: unknown[] } | { ok: false; error: string }> {
  try {
    const qs = new URLSearchParams({ group, from, to });
    const r = await backend<{ points: unknown[] }>(`/admin/tenants/${encodeURIComponent(tenantId)}/bank-usage?${qs}`);
    return { ok: true, points: r.points };
  } catch (err) {
    const e = toActionError(err);
    return { ok: false, error: e.ok ? 'Lỗi' : e.error };
  }
}

export async function deleteShopBankBilling(tenantId: string): Promise<ActionResult> {
  try {
    await backend(`/admin/tenants/${encodeURIComponent(tenantId)}/bank-billing`, { method: 'DELETE' });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath(`/admin/tenants/${tenantId}`);
  return { ok: true, message: 'Đã thôi thu phí loa đọc tiền' };
}

// ---------- Thiết bị (bước G) ----------

type Done<T = unknown> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

async function devCall<T extends object>(path: string, method: string, body: unknown, revalidate: string[]): Promise<Done<T>> {
  let out: T;
  try {
    out = await backend<T>(path, { method, body });
  } catch (err) {
    const e = toActionError(err);
    return e.ok ? { ok: false, error: 'Lỗi' } : { ok: false, error: e.error, fields: e.fields };
  }
  for (const p of ['/admin/devices', ...revalidate]) revalidatePath(p);
  return { ok: true, ...out };
}

export interface DeviceModelInput {
  type: string;
  brand: string;
  model: string;
  costPrice: number;
  salePrice: number;
  warrantyMonths: number;
  isActive: boolean;
  tracking: 'serial' | 'quantity';
  unit: string;
  description: string | null;
}

export async function saveDeviceModel(id: string | null, input: DeviceModelInput) {
  return devCall<{ id: string }>(
    id ? `/admin/device-models/${encodeURIComponent(id)}` : '/admin/device-models',
    id ? 'PATCH' : 'POST',
    input,
    ['/admin/devices/models'],
  );
}

/** Nhập kho vật tư (giấy in, tem, phụ kiện). */
export async function stockSupply(modelId: string, qty: number, costPrice: number, note: string) {
  return devCall<{ stockQty: number }>('/admin/supplies/stock-in', 'POST', { modelId, qty, costPrice, note }, ['/admin/devices/models']);
}

/** Bán vật tư cho shop → hoá đơn (trừ tồn kho). */
export async function sellSupplies(tenantId: string, items: { modelId: string; qty: number; price: number }[], createInvoice: boolean, note: string) {
  return devCall<{ invoice: { id: string; code: string; total: number } | null; total: number }>(
    '/admin/supplies/sell',
    'POST',
    { tenantId, items, createInvoice, note },
    ['/admin/devices/models', `/admin/tenants/${tenantId}`, '/admin/invoices'],
  );
}

/** Nhập kho máy: theo danh sách serial, hoặc theo số lượng (backend cấp mã tạm KSN-…, điền serial thật sau). */
export async function stockDevices(modelId: string, input: { serials: string[] } | { qty: number }, costPrice: number | null, note: string) {
  return devCall<{ created: number }>(
    '/admin/devices/bulk',
    'POST',
    { modelId, ...input, ...(costPrice !== null ? { costPrice } : {}), note },
    ['/admin/devices/models'],
  );
}

/** Đổi mã tạm / serial nhập sai sang serial thật. */
export async function setDeviceSerial(id: string, serial: string) {
  return devCall<{ serial: string }>(`/admin/devices/${encodeURIComponent(id)}/serial`, 'PATCH', { serial }, [`/admin/devices/${id}`, '/tech']);
}

export async function sellDevices(tenantId: string, items: { deviceId: string; price: number }[], createInvoice: boolean, note: string) {
  return devCall<{ invoice: { id: string; code: string; total: number } | null }>(
    '/admin/devices/sell',
    'POST',
    { tenantId, items, createInvoice, note },
    [`/admin/tenants/${tenantId}`, '/admin/invoices', '/admin/devices/models'],
  );
}

export async function deviceWarrantyIn(id: string, note: string, loanDeviceId: string | null) {
  return devCall(`/admin/devices/${encodeURIComponent(id)}/warranty-in`, 'POST', { note, loanDeviceId }, [`/admin/devices/${id}`]);
}

export async function deviceWarrantyOut(id: string, note: string, repairFee: number) {
  return devCall<{ invoice: { id: string; code: string } | null }>(`/admin/devices/${encodeURIComponent(id)}/warranty-out`, 'POST', { note, repairFee }, [
    `/admin/devices/${id}`,
    '/admin/invoices',
  ]);
}

export async function disposeDevice(id: string, to: 'returned' | 'retired', note: string) {
  return devCall(`/admin/devices/${encodeURIComponent(id)}/dispose`, 'POST', { to, note }, [`/admin/devices/${id}`]);
}

export async function addDeviceNote(id: string, note: string) {
  return devCall(`/admin/devices/${encodeURIComponent(id)}/notes`, 'POST', { note }, [`/admin/devices/${id}`]);
}

// ---------- Dữ liệu cloud ----------

export async function archiveCloudData(tenantId: string) {
  return devCall(`/admin/tenants/${encodeURIComponent(tenantId)}/cloud-archive`, 'POST', {}, [`/admin/tenants/${tenantId}`]);
}

export async function restoreCloudData(tenantId: string) {
  return devCall(`/admin/tenants/${encodeURIComponent(tenantId)}/cloud-restore`, 'POST', {}, [`/admin/tenants/${tenantId}`]);
}

// ---------- Tài khoản chủ shop ----------

export async function createOwnerAccount(tenantId: string, email: string, name: string, phone: string) {
  return devCall<{ email: string; password: string }>(`/admin/tenants/${encodeURIComponent(tenantId)}/owners`, 'POST', { email, name, phone: phone || null }, [
    `/admin/tenants/${tenantId}`,
  ]);
}

export async function resetOwnerPassword(tenantId: string, id: string) {
  return devCall<{ password: string }>(`/admin/owners/${encodeURIComponent(id)}/reset-password`, 'POST', {}, [`/admin/tenants/${tenantId}`]);
}

export async function setOwnerActive(tenantId: string, id: string, active: boolean) {
  return devCall(`/admin/owners/${encodeURIComponent(id)}/active`, 'POST', { active }, [`/admin/tenants/${tenantId}`]);
}

// ---------- Tin nhắn ----------

export async function retryNotification(id: string) {
  return devCall(`/admin/notifications/${encodeURIComponent(id)}/retry`, 'POST', {}, ['/admin/notifications']);
}

// ---------- Gói cước ----------

export async function updatePlan(id: string, patch: Partial<Omit<Plan, 'id'>>): Promise<ActionResult> {
  try {
    await backend<Plan>(`/admin/plans/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath('/admin/plans');
  return { ok: true, message: 'Đã lưu gói cước' };
}

// ---------- Tài khoản Admin / kỹ thuật viên ----------

export async function createAdminUser(email: string, name: string, role: AdminUser['role']) {
  return devCall<{ email: string; password: string }>('/admin/users', 'POST', { email, name, role }, ['/admin/users']);
}

export async function resetAdminPassword(id: string) {
  return devCall<{ password: string }>(`/admin/users/${encodeURIComponent(id)}/reset-password`, 'POST', {}, ['/admin/users']);
}

export async function setAdminActive(id: string, active: boolean) {
  return devCall(`/admin/users/${encodeURIComponent(id)}/active`, 'POST', { active }, ['/admin/users']);
}

export async function changeOwnPassword(current: string, next: string) {
  return devCall('/admin/auth/password', 'POST', { current, next }, []);
}

// ---------- Chấm đỏ ở sidebar admin ----------

/** Số mục cần xử lý (khách/sự cố "Mới", hoá đơn chờ thanh toán), theo href của mục sidebar. Lỗi → coi như 0. */
export async function adminNavBadges(): Promise<Record<string, number>> {
  const count = (path: string, status: string) =>
    backendList<unknown>(`${path}?status=${status}&limit=1`).then(
      (r) => r.total,
      () => 0,
    );
  const [leads, incidents, invoices] = await Promise.all([
    count('/admin/leads', 'new'),
    count('/admin/incidents', 'new'),
    count('/admin/invoices', 'open'),
  ]);
  return { '/admin/leads': leads, '/admin/incidents': incidents, '/admin/invoices': invoices };
}

// ---------- Khách đăng ký (landing) ----------

export async function updateLead(id: string, patch: { status?: string; note?: string | null; adminNote?: string | null; tenantId?: string | null }) {
  try {
    await backend(`/admin/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
  } catch (err) {
    const e = toActionError(err);
    return { ok: false as const, error: e.ok ? 'Lỗi' : e.error, fields: e.ok ? undefined : e.fields };
  }
  revalidatePath('/admin/leads');
  revalidatePath(`/admin/leads/${id}`);
  return { ok: true as const };
}

// ---------- Sự cố & hồ sơ nhà cung cấp ----------

export async function updateIncident(id: string, patch: { status?: string; note?: string | null; public?: boolean; adminNote?: string | null; assignedTo?: string | null }) {
  try {
    await backend(`/admin/incidents/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
  } catch (err) {
    const e = toActionError(err);
    return { ok: false as const, error: e.ok ? 'Lỗi' : e.error, fields: e.ok ? undefined : e.fields };
  }
  revalidatePath('/admin/incidents');
  revalidatePath(`/admin/incidents/${id}`);
  return { ok: true as const };
}

export interface ProviderProfileInput {
  name: string;
  phone: string;
  zalo: string;
  email: string;
  address: string;
  website: string;
  facebook: string;
  hours: string;
}

export async function saveProviderProfile(input: ProviderProfileInput) {
  try {
    await backend('/admin/provider-profile', { method: 'PUT', body: input });
  } catch (err) {
    const e = toActionError(err);
    return { ok: false as const, error: e.ok ? 'Lỗi' : e.error, fields: e.ok ? {} : (e.fields ?? {}) };
  }
  // Landing page, cổng chủ shop đọc hồ sơ lúc dựng trang → làm mới để thấy ngay
  revalidatePath('/', 'layout');
  return { ok: true as const };
}
