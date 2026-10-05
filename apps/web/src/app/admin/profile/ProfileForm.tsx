'use client';

import { useState, useTransition } from 'react';
import { Save } from 'lucide-react';
import { phoneError } from '@pos/shared-types';
import { Alert, Button, Card, Field, FormGrid, Input, PhoneInput, Stack, useToast } from '@pos/ui';
import { emailError } from '@/lib/validate';
import { saveProviderProfile, type ProviderProfileInput } from '../../actions';

const LABELS: { key: keyof ProviderProfileInput; label: string; hint?: string; placeholder?: string; full?: boolean }[] = [
  { key: 'name', label: 'Tên hiển thị / công ty', placeholder: 'Mở Hàng' },
  { key: 'phone', label: 'Hotline', placeholder: '0909 123 456', hint: 'Hiện ở landing page, trang lỗi, cổng chủ shop, app bán hàng' },
  { key: 'zalo', label: 'Zalo hỗ trợ', placeholder: '0909123456 hoặc https://zalo.me/…', hint: 'Ghi số điện thoại là đủ — tự đổi thành link zalo.me' },
  { key: 'email', label: 'Email', placeholder: 'hotro@mohang.vn' },
  { key: 'hours', label: 'Giờ hỗ trợ', placeholder: '8:00 – 21:00 hằng ngày' },
  { key: 'website', label: 'Website', placeholder: 'https://mohang.vn' },
  { key: 'address', label: 'Địa chỉ', placeholder: 'Số nhà, đường, quận, tỉnh', full: true },
  { key: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/…', full: true },
];

/** Hồ sơ nhà cung cấp: sửa một lần — landing page, cổng chủ shop, app bán hàng, trang lỗi cập nhật theo. */
export function ProfileForm({ initial }: { initial: Partial<Record<keyof ProviderProfileInput, string | null>> }) {
  const toast = useToast();
  const [v, setV] = useState<ProviderProfileInput>(
    Object.fromEntries(LABELS.map(({ key }) => [key, initial[key] ?? ''])) as unknown as ProviderProfileInput,
  );
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof ProviderProfileInput, value: string) => {
    setV((x) => ({ ...x, [key]: value }));
    setFields(({ [key]: _, ...rest }) => rest);
  };

  const save = () =>
    start(async () => {
      setError(null);
      const local: Record<string, string> = {};
      const phone = phoneError(v.phone);
      const email = emailError(v.email);
      if (phone) local['phone'] = phone;
      if (email) local['email'] = email;
      setFields(local);
      if (Object.keys(local).length) return;
      const r = await saveProviderProfile(v);
      if (!r.ok) {
        setFields(r.fields);
        return setError(Object.keys(r.fields).length ? 'Kiểm tra lại các ô báo đỏ bên dưới' : r.error);
      }
      toast.success('Đã lưu hồ sơ', 'Landing page, cổng chủ shop và app bán hàng đã cập nhật');
    });

  return (
    <Card title="Thông tin liên hệ">
      <form noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Stack gap={16}>
          {error && <Alert>{error}</Alert>}
          <FormGrid>
            {LABELS.map(({ key, label, hint, placeholder, full }) => (
              <Field key={key} label={label} hint={hint} full={full} error={fields[key]}>
                {key === 'phone' ? (
                  <PhoneInput value={v[key]} placeholder={placeholder} invalid={!!fields[key]} onChange={(e) => set(key, e.target.value)} />
                ) : (
                  <Input value={v[key]} placeholder={placeholder} invalid={!!fields[key]} onChange={(e) => set(key, e.target.value)} />
                )}
              </Field>
            ))}
          </FormGrid>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" icon={Save} loading={pending}>
              Lưu hồ sơ
            </Button>
          </div>
        </Stack>
      </form>
    </Card>
  );
}
