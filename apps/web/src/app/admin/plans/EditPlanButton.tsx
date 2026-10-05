'use client';

import { useState, useTransition } from 'react';
import { Pencil, Save } from 'lucide-react';
import { Alert, Button, Checkbox, Field, FormGrid, Input, Modal, MoneyInput, NumberInput, Stack, useFieldErrors, useToast } from '@pos/ui';
import { FEATURE_LABEL, type Plan, type PlanFeatureKey } from '@/lib/types';
import { updatePlan } from '../../actions';

export function EditPlanButton({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" icon={Pencil} onClick={() => setOpen(true)}>
        Sửa
      </Button>
      {open && <EditPlanModal plan={plan} onClose={() => setOpen(false)} />}
    </>
  );
}

function EditPlanModal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState(plan);
  const [unlimited, setUnlimited] = useState(plan.limits.maxProducts === null);
  const [error, setError] = useState<string | null>(null);
  // Khoá lỗi theo đường dẫn của backend: name, priceMonthly, limits.maxStaff…
  const fe = useFieldErrors();
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof Plan>(k: K, v: Plan[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    fe.clear(k);
  };
  const setLimit = (k: keyof Plan['limits'], v: number | null) => {
    setForm((f) => ({ ...f, limits: { ...f.limits, [k]: v } }));
    fe.clear(`limits.${k}`);
  };
  const setFeature = (k: PlanFeatureKey, v: boolean) => setForm((f) => ({ ...f, features: { ...f.features, [k]: v } }));

  const save = () =>
    startTransition(async () => {
      setError(null);
      const { maxPosDevices, maxStaff, maxProducts } = form.limits;
      const ok = fe.check({
        name: !form.name.trim() && 'Nhập tên gói',
        'limits.maxPosDevices': (maxPosDevices < 1 || maxPosDevices > 100) && 'Từ 1 đến 100 máy',
        'limits.maxStaff': (maxStaff < 0 || maxStaff > 1000) && 'Từ 0 đến 1000 (0 = chỉ tài khoản chủ shop)',
        'limits.maxProducts': !unlimited && (maxProducts ?? 0) < 1 && 'Ít nhất 1 sản phẩm',
      });
      if (!ok) return;
      const res = await updatePlan(plan.id, {
        name: form.name,
        description: form.description,
        priceMonthly: form.priceMonthly,
        priceSemiannual: form.priceSemiannual,
        priceYearly: form.priceYearly,
        limits: { ...form.limits, maxProducts: unlimited ? null : form.limits.maxProducts },
        features: form.features,
        isPublic: form.isPublic,
      });
      if (res.ok) {
        toast.success(res.message ?? 'Đã lưu', form.name);
        onClose();
      } else {
        fe.setErrors(res.fields ?? {});
        setError(res.error);
      }
    });

  // Gợi ý giá theo công thức trong BOOTSTRAPPED_POS_PLAN: 6 tháng = −5%, năm = 10 tháng.
  const suggest = () => {
    set('priceSemiannual', Math.round((form.priceMonthly * 6 * 0.95) / 1000) * 1000);
    set('priceYearly', form.priceMonthly * 10);
  };

  return (
    <Modal
      title={`Sửa gói · ${plan.name}`}
      subtitle={<span className="mono">{plan.code}</span>}
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" icon={Save} loading={pending}>
            Lưu gói
          </Button>
        </>
      }
    >
      <Stack gap={18}>
        {error && <Alert>{error}</Alert>}
        <FormGrid>
          <Field label="Tên gói" required error={fe.errors.name}>
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <div className="ui-field">
            <span className="ui-field__label">Hiển thị trên trang giá</span>
            <Checkbox checked={form.isPublic} onChange={(v) => set('isPublic', v)} label="Công khai" />
          </div>
          <Field label="Mô tả" full error={fe.errors.description}>
            <Input value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} />
          </Field>
        </FormGrid>

        <FormGrid cols={3}>
          <Field label="Giá / tháng" error={fe.errors.priceMonthly}>
            <MoneyInput value={form.priceMonthly} onChange={(v) => set('priceMonthly', v)} />
          </Field>
          <Field label="Giá 6 tháng" error={fe.errors.priceSemiannual}>
            <MoneyInput value={form.priceSemiannual} onChange={(v) => set('priceSemiannual', v)} />
          </Field>
          <Field label="Giá / năm" error={fe.errors.priceYearly}>
            <MoneyInput value={form.priceYearly} onChange={(v) => set('priceYearly', v)} />
          </Field>
        </FormGrid>
        <div>
          <Button size="sm" variant="ghost" onClick={suggest}>
            Tính lại giá 6 tháng (−5%) và năm (10 tháng) theo giá tháng
          </Button>
        </div>

        <FormGrid cols={3}>
          <Field label="Số máy POS tối đa" required error={fe.errors['limits.maxPosDevices']}>
            <NumberInput min={1} value={form.limits.maxPosDevices} onChange={(v) => setLimit('maxPosDevices', v)} />
          </Field>
          <Field label="Số thu ngân / nhân viên (ngoài chủ shop)" required error={fe.errors['limits.maxStaff']}>
            <NumberInput min={0} value={form.limits.maxStaff} onChange={(v) => setLimit('maxStaff', v)} />
          </Field>
          <Field label="Số sản phẩm tối đa" error={fe.errors['limits.maxProducts']}>
            {unlimited ? (
              <Button onClick={() => (setUnlimited(false), setLimit('maxProducts', form.limits.maxProducts ?? 500))}>Không giới hạn — bấm để đặt</Button>
            ) : (
              <NumberInput min={1} value={form.limits.maxProducts ?? 500} onChange={(v) => setLimit('maxProducts', v)} />
            )}
          </Field>
        </FormGrid>
        {!unlimited && (
          <div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setUnlimited(true);
                fe.clear('limits.maxProducts');
              }}
            >
              Bỏ giới hạn số sản phẩm
            </Button>
          </div>
        )}

        <div>
          <span className="ui-field__label">Tính năng</span>
          <div className="feature-grid" style={{ marginTop: 8 }}>
            {(Object.keys(FEATURE_LABEL) as PlanFeatureKey[]).map((k) => (
              <Checkbox key={k} checked={form.features[k]} onChange={(v) => setFeature(k, v)} label={FEATURE_LABEL[k]} />
            ))}
          </div>
        </div>
      </Stack>
    </Modal>
  );
}
