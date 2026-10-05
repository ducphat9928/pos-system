'use client';

import { useState, useTransition } from 'react';
import { FileText, Repeat } from 'lucide-react';
import { Alert, Button, Field, formatVnd, Modal, Segmented, Select, Stack } from '@pos/ui';
import type { Plan } from '@/lib/types';
import { subscribeTenant } from '../../../actions';

type Cycle = 'monthly' | 'semiannual' | 'yearly';
const PRICE_KEY = { monthly: 'priceMonthly', semiannual: 'priceSemiannual', yearly: 'priceYearly' } as const;

interface Props {
  tenantId: string;
  plans: Plan[];
  currentPlanCode: string | null;
  /** Gói đã chọn lúc tạo shop (theo loại hình) — mặc định khi chưa có gói trả tiền. */
  preferredPlanId?: string | null;
  defaultCycle?: Cycle;
  /** Đang có kỳ đã trả tiền còn hạn → đổi gói sẽ được trừ tiền cũ chưa dùng. */
  hasPaidPeriod: boolean;
}

/** Đăng ký / đổi gói → tạo hoá đơn (gói có hiệu lực khi hoá đơn được thanh toán). */
export function SubscribeButton({ tenantId, plans, currentPlanCode, preferredPlanId, defaultCycle, hasPaidPeriod }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="primary" icon={currentPlanCode ? Repeat : FileText} onClick={() => setOpen(true)}>
        {currentPlanCode ? 'Gia hạn / đổi gói' : 'Đăng ký gói'}
      </Button>
      {open && <SubscribeModal {...{ tenantId, plans, currentPlanCode, preferredPlanId, defaultCycle, hasPaidPeriod }} onClose={() => setOpen(false)} />}
    </>
  );
}

function SubscribeModal({ tenantId, plans, currentPlanCode, preferredPlanId, defaultCycle, hasPaidPeriod, onClose }: Props & { onClose: () => void }) {
  // Đang trả tiền → mặc định gói hiện tại (gia hạn); dùng thử / chưa có gói → gói đã chọn cho shop
  const current = plans.find((p) => p.code === currentPlanCode)?.id;
  const [planId, setPlanId] = useState((hasPaidPeriod ? current : preferredPlanId || current) ?? plans[0]?.id ?? '');
  const [cycle, setCycle] = useState<Cycle>(defaultCycle ?? 'yearly');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const plan = plans.find((p) => p.id === planId);
  const price = plan ? plan[PRICE_KEY[cycle]] : 0;
  const switching = plan && plan.code !== currentPlanCode;

  const submit = () =>
    start(async () => {
      // Thành công → server action chuyển sang trang hoá đơn.
      const r = await subscribeTenant(tenantId, planId, cycle);
      if (r && !r.ok) setError(r.error);
    });

  return (
    <Modal
      title={currentPlanCode ? 'Gia hạn / đổi gói' : 'Đăng ký gói cước'}
      subtitle="Tạo hoá đơn — gói có hiệu lực khi hoá đơn được thanh toán"
      size="md"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={FileText} loading={pending} disabled={!plan}>
            Tạo hoá đơn {formatVnd(price)}đ
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        <Field label="Gói cước" required>
          <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {formatVnd(p.priceMonthly)}đ/tháng{p.code === currentPlanCode ? ' (đang dùng)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <div className="ui-field">
          <span className="ui-field__label">Chu kỳ</span>
          <Segmented
            value={cycle}
            onChange={setCycle}
            items={[
              { id: 'monthly', label: `Tháng · ${formatVnd(plan?.priceMonthly ?? 0)}đ` },
              { id: 'semiannual', label: `6 tháng · ${formatVnd(plan?.priceSemiannual ?? 0)}đ` },
              { id: 'yearly', label: `Năm · ${formatVnd(plan?.priceYearly ?? 0)}đ` },
            ]}
          />
        </div>
        {switching && hasPaidPeriod && <Alert tone="info">Đổi gói giữa kỳ: hệ thống tự trừ tiền gói cũ chưa dùng vào hoá đơn mới.</Alert>}
      </Stack>
    </Modal>
  );
}
