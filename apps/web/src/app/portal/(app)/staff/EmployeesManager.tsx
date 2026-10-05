'use client';

import { useState, useTransition } from 'react';
import { KeyRound, Pencil, UserPlus } from 'lucide-react';
import { PAY_TYPE_LABEL, phoneError, type PayType } from '@pos/shared-types';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  formatVnd,
  FormGrid,
  IconButton,
  Input,
  Modal,
  MoneyInput,
  NumberInput,
  PhoneInput,
  Select,
  Stack,
  TableWrap,
  Textarea,
  useFieldErrors,
  useToast,
} from '@pos/ui';
import { saveEmployee, setEmployeePin, type EmployeeInput } from '../../actions';
import type { Employee } from '../_payroll/types';
import type { StaffAccount } from './StaffManager';

const EMPTY: EmployeeInput = {
  name: '',
  phone: null,
  position: null,
  userId: null,
  payType: 'monthly',
  baseSalary: 0,
  rate: 0,
  allowance: 0,
  standardDays: 26,
  startDate: null,
  isActive: true,
  note: null,
};

const payText = (e: Pick<Employee, 'payType' | 'baseSalary' | 'rate'>) =>
  e.payType === 'monthly' ? `${formatVnd(e.baseSalary)}đ / tháng` : `${formatVnd(e.rate)}đ / ${e.payType === 'daily' ? 'công' : 'giờ'}`;

/** Hồ sơ nhân viên + cách tính lương + PIN chấm công (gói có tính năng payroll). */
export function EmployeesManager({ employees, accounts, maxStaff }: { employees: Employee[]; accounts: StaffAccount[]; maxStaff: number }) {
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [pinFor, setPinFor] = useState<Employee | null>(null);
  const active = employees.filter((e) => e.isActive).length;

  return (
    <Card
      title={`Hồ sơ & lương nhân viên · ${active}/${maxStaff}`}
      description="Cách tính lương và PIN chấm công trên máy bán hàng — phục vụ, pha chế không cần tài khoản app vẫn chấm công được"
      actions={
        <Button size="sm" variant="primary" icon={UserPlus} disabled={active >= maxStaff} onClick={() => setEditing('new')}>
          Thêm nhân viên
        </Button>
      }
    >
      {active >= maxStaff && (
        <Alert tone="info" className="mb">
          Đã đủ {maxStaff} nhân viên của gói hiện tại — cho nghỉ bớt nhân viên cũ hoặc nâng gói để thêm.
        </Alert>
      )}
      {employees.length === 0 ? (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Chưa có nhân viên. Thêm nhân viên, chọn cách trả lương (tháng / ngày / giờ) và đặt PIN để chấm công trên máy bán hàng.
        </p>
      ) : (
        <TableWrap>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Nhân viên</th>
                <th>Cách trả lương</th>
                <th className="num">Phụ cấp</th>
                <th>PIN chấm công</th>
                <th>Tài khoản app</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id} className={e.isActive ? undefined : 'muted'}>
                  <td>
                    <b>{e.name}</b> {!e.isActive && <Badge tone="neutral">Đã nghỉ</Badge>}
                    <div className="cell-sub">{[e.position, e.phone].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td>
                    {payText(e)}
                    <div className="cell-sub">
                      {PAY_TYPE_LABEL[e.payType]}
                      {e.payType === 'monthly' && ` · ${e.standardDays} công chuẩn`}
                    </div>
                  </td>
                  <td className="num">{e.allowance ? `${formatVnd(e.allowance)}đ` : '—'}</td>
                  <td>{e.hasPin ? <Badge tone="success">Đã đặt</Badge> : <Badge tone="warning">Chưa đặt</Badge>}</td>
                  <td className="cell-sub">{e.userEmail ?? '—'}</td>
                  <td className="nowrap" style={{ textAlign: 'right' }}>
                    <IconButton icon={KeyRound} label="Đặt PIN chấm công" size="sm" variant="ghost" onClick={() => setPinFor(e)} />
                    <IconButton icon={Pencil} label="Sửa" size="sm" variant="ghost" onClick={() => setEditing(e)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {editing && <EmployeeModal employee={editing === 'new' ? null : editing} accounts={accounts} onClose={() => setEditing(null)} />}
      {pinFor && <PinModal employee={pinFor} onClose={() => setPinFor(null)} />}
    </Card>
  );
}

function EmployeeModal({ employee, accounts, onClose }: { employee: Employee | null; accounts: StaffAccount[]; onClose: () => void }) {
  const toast = useToast();
  const [v, setV] = useState<EmployeeInput>(employee ? { ...EMPTY, ...employee } : EMPTY);
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<keyof EmployeeInput>();
  const [pending, start] = useTransition();
  const set = (patch: Partial<EmployeeInput>) => {
    setV((x) => ({ ...x, ...patch }));
    fe.clear(...(Object.keys(patch) as (keyof EmployeeInput)[]));
  };

  const submit = () =>
    start(async () => {
      setError(null);
      const ok = fe.check({
        name: !v.name.trim() && 'Nhập họ tên nhân viên',
        phone: v.phone?.trim() ? phoneError(v.phone) : null,
        standardDays: v.payType === 'monthly' && (v.standardDays < 1 || v.standardDays > 31) && 'Số công chuẩn từ 1 đến 31',
      });
      if (!ok) return;
      const { name, phone, position, userId, payType, baseSalary, rate, allowance, standardDays, startDate, isActive, note } = v;
      const r = await saveEmployee(employee?.id ?? null, {
        name,
        phone: phone?.trim() || null,
        position: position?.trim() || null,
        userId,
        payType,
        baseSalary,
        rate,
        allowance,
        standardDays,
        startDate: startDate || null,
        isActive,
        note: note?.trim() || null,
      });
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success(employee ? 'Đã lưu nhân viên' : 'Đã thêm nhân viên', employee ? undefined : 'Đặt PIN để nhân viên chấm công trên máy bán hàng');
      onClose();
    });

  return (
    <Modal
      title={employee ? 'Sửa nhân viên' : 'Thêm nhân viên'}
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Checkbox checked={v.isActive} onChange={(isActive) => set({ isActive })} label="Đang làm việc" />
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" loading={pending}>
            Lưu
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        <FormGrid>
          <Field label="Họ tên" required error={fe.errors.name}>
            <Input autoFocus value={v.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Chức vụ" error={fe.errors.position}>
            <Input value={v.position ?? ''} onChange={(e) => set({ position: e.target.value })} placeholder="Thu ngân, pha chế, phục vụ, thợ…" />
          </Field>
          <Field label="Số điện thoại" error={fe.errors.phone}>
            <PhoneInput value={v.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="Ngày vào làm" error={fe.errors.startDate}>
            <Input type="date" value={v.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || null })} />
          </Field>
          <Field label="Cách trả lương">
            <Select value={v.payType} onChange={(e) => set({ payType: e.target.value as PayType })}>
              {(Object.keys(PAY_TYPE_LABEL) as PayType[]).map((k) => (
                <option key={k} value={k}>
                  {PAY_TYPE_LABEL[k]}
                </option>
              ))}
            </Select>
          </Field>
          {v.payType === 'monthly' ? (
            <>
              <Field label="Lương tháng" error={fe.errors.baseSalary} hint="Đi đủ công chuẩn thì nhận đủ; thiếu công trừ theo tỉ lệ">
                <MoneyInput value={v.baseSalary} onChange={(baseSalary) => set({ baseSalary })} />
              </Field>
              <Field label="Số công chuẩn / tháng" required error={fe.errors.standardDays}>
                <NumberInput value={v.standardDays} min={1} max={31} onChange={(standardDays) => set({ standardDays: Math.min(31, standardDays) })} />
              </Field>
            </>
          ) : (
            <Field label={v.payType === 'daily' ? 'Đơn giá / công' : 'Đơn giá / giờ'} error={fe.errors.rate}>
              <MoneyInput value={v.rate} onChange={(rate) => set({ rate })} />
            </Field>
          )}
          <Field label="Phụ cấp / tháng" error={fe.errors.allowance} hint="Ăn trưa, xăng xe… — tính khi có đi làm trong tháng">
            <MoneyInput value={v.allowance} onChange={(allowance) => set({ allowance })} />
          </Field>
          <Field label="Tài khoản app bán hàng" error={fe.errors.userId} hint="Gắn nếu nhân viên có tài khoản thu ngân (mục bên dưới)">
            <Select value={v.userId ?? ''} onChange={(e) => set({ userId: e.target.value || null })}>
              <option value="">— Không có —</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.email}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Ghi chú" full error={fe.errors.note}>
            <Textarea rows={2} value={v.note ?? ''} onChange={(e) => set({ note: e.target.value })} />
          </Field>
        </FormGrid>
        <Alert tone="info">
          Công: ngày làm từ 4 giờ trở lên = 1 công, ít hơn = nửa công. Lương tháng = lương × công ÷ công chuẩn; lương ngày = đơn giá × công; lương
          giờ = đơn giá × số giờ.
        </Alert>
      </Stack>
    </Modal>
  );
}

function PinModal({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = (value: string | null) =>
    start(async () => {
      setError(null);
      if (value !== null && !/^\d{4,6}$/.test(value)) return setPinError(value ? 'PIN gồm 4–6 chữ số' : 'Nhập PIN mới');
      const r = await setEmployeePin(employee.id, value);
      if (!r.ok) {
        setPinError(r.fields?.pin ?? null);
        return setError(r.error);
      }
      toast.success(value ? 'Đã đặt PIN chấm công' : 'Đã xoá PIN', employee.name);
      onClose();
    });

  return (
    <Modal
      title="PIN chấm công"
      subtitle={`${employee.name} nhập PIN này trên máy bán hàng (trang Chấm công) để vào ca / ra ca`}
      size="sm"
      onClose={onClose}
      onSubmit={() => save(pin)}
      footer={
        <>
          {employee.hasPin && (
            <Button variant="danger-ghost" onClick={() => save(null)} disabled={pending}>
              Xoá PIN
            </Button>
          )}
          <span className="spacer" />
          <Button type="submit" variant="primary" loading={pending}>
            Lưu PIN
          </Button>
        </>
      }
    >
      {error && <Alert className="mb">{error}</Alert>}
      <Field label="PIN mới (4–6 chữ số)" required error={pinError} hint="Báo riêng cho nhân viên — không ai xem lại được PIN đã lưu">
        <Input
          autoFocus
          className="mono"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ''));
            setPinError(null);
          }}
          style={{ fontSize: 22, letterSpacing: 6, textAlign: 'center' }}
        />
      </Field>
    </Modal>
  );
}
