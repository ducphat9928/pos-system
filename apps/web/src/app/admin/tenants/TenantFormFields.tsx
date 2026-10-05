'use client';

import { Field, FormGrid, Input, PhoneInput, Select, Textarea } from '@pos/ui';
import { TENANT_STATUS, type DeviceModel, type Plan, type Tenant } from '@/lib/types';
import { ShopSetupFields } from './ShopSetupFields';

interface Props {
  tenant?: Tenant;
  /** Lỗi theo trường từ backend (zod issues). */
  fields?: Record<string, string>;
  /** Giá trị vừa gửi khi bị lỗi — ưu tiên hơn dữ liệu gốc để không mất chữ đã gõ. */
  values?: Record<string, string>;
  showStatus?: boolean;
}

interface SetupProps {
  tenant?: Tenant;
  plans: Plan[];
  models: DeviceModel[];
}

/** Các ô nhập dùng chung cho form tạo và sửa cửa hàng (form không kiểm soát — server action đọc FormData). */
export function TenantFormFields({ tenant, fields = {}, values, showStatus }: Props) {
  const v = (key: string, fallback: string | null | undefined) => values?.[key] ?? fallback ?? '';
  return (
    <FormGrid>
      <Field label="Tên cửa hàng" required error={fields['name']} full>
        <Input name="name" defaultValue={v('name', tenant?.name)} placeholder="VD: Linh Kiện PC Minh Phát" required autoFocus={!tenant} />
      </Field>
      <Field label="Mã shop" required hint="3–16 chữ IN HOA/số, không dấu — dùng trong nội dung chuyển khoản" error={fields['code']}>
        <Input
          name="code"
          className="mono"
          defaultValue={v('code', tenant?.code)}
          placeholder="VD: MINHPHAT"
          required
          invalid={!!fields['code']}
          style={{ textTransform: 'uppercase' }}
        />
      </Field>
      {showStatus ? (
        <Field label="Trạng thái" hint="Sau này trạng thái hết hạn sẽ do hệ thống tự tính" error={fields['status']}>
          <Select name="status" defaultValue={v('status', tenant?.status)}>
            {Object.entries(TENANT_STATUS).map(([k, s]) => (
              <option key={k} value={k}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field label="Tỉnh / thành" error={fields['province']}>
          <Input name="province" defaultValue={v('province', tenant?.province)} />
        </Field>
      )}
      {showStatus && (
        <Field
          label="Chế độ mạng"
          error={fields['offlineMode']}
          hint="Máy bán hàng phải lên mạng xác thực định kỳ, quá hạn thì khoá đến khi có mạng. Chế độ chợ chỉ áp dụng khi shop đã trả tiền."
        >
          <Select name="offlineMode" defaultValue={v('offlineMode', tenant?.offlineMode ?? 'normal')}>
            <option value="normal">Thường — lên mạng ít nhất 7 ngày / lần</option>
            <option value="market">Chợ / ít mạng — 30 ngày / lần</option>
          </Select>
        </Field>
      )}
      <Field label="Chủ shop" error={fields['ownerName']}>
        <Input name="ownerName" defaultValue={v('ownerName', tenant?.ownerName)} />
      </Field>
      <Field label="Số điện thoại" error={fields['phone']}>
        <PhoneInput name="phone" defaultValue={v('phone', tenant?.phone)} />
      </Field>
      <Field label="Email" error={fields['email']}>
        <Input name="email" type="email" defaultValue={v('email', tenant?.email)} invalid={!!fields['email']} />
      </Field>
      {showStatus && (
        <Field label="Tỉnh / thành" error={fields['province']}>
          <Input name="province" defaultValue={v('province', tenant?.province)} />
        </Field>
      )}
      <Field label="Địa chỉ" error={fields['address']} full>
        <Input name="address" defaultValue={v('address', tenant?.address)} />
      </Field>
      <Field label="Nhãn" hint="Cách nhau bằng dấu phẩy, vd: shop PC, khách quen" error={fields['tags']} full>
        <Input name="tags" defaultValue={v('tags', tenant?.tags.join(', '))} />
      </Field>
      <Field label="Ghi chú nội bộ" error={fields['note']} full>
        <Textarea name="note" rows={3} defaultValue={v('note', tenant?.note)} />
      </Field>
    </FormGrid>
  );
}

/** Khối cấu hình (loại hình, quy mô, gói, thiết bị) — đặt riêng để form tạo hiện nó trước thông tin liên hệ. */
export function TenantSetupFields({ tenant, plans, models }: SetupProps) {
  return (
    <ShopSetupFields
      plans={plans}
      models={models}
      initial={
        tenant && {
          shopType: tenant.shopType,
          shopScale: tenant.shopScale,
          preferredPlanId: tenant.preferredPlanId,
          hardwareQuote: tenant.hardwareQuote,
        }
      }
    />
  );
}
