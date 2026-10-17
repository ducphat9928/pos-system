import { useEffect, useState } from 'react';
import { Printer, Save, Send, Trash2 } from 'lucide-react';
import type { Voucher, VoucherInput, VoucherIssueInput } from '@shared/ipc';
import { voucherLabel } from '@shared/vouchers';
import { Alert, Button, Checkbox, Field, FormGrid, Input, Modal, MoneyInput, NumberInput, Segmented, Select, Stack, formatVnd, useToast } from '@pos/ui';
import { useShopSettings } from '../../hooks/useShopSettings';

type Common = Omit<VoucherInput, 'code' | 'customerId'>;

const EMPTY: Common = {
  name: '',
  kind: 'percent',
  value: 10,
  maxDiscount: 0,
  minOrder: 0,
  startsOn: null,
  endsOn: null,
  usageLimit: 0,
  isActive: true,
};

/** Các ô chung của voucher: tên, mức giảm, điều kiện, thời hạn. */
function VoucherFields({ form, set, usageHint }: { form: Common; set: <K extends keyof Common>(k: K, v: Common[K]) => void; usageHint: string }) {
  return (
    <FormGrid>
      <Field label="Tên chương trình" required full hint="In trên phiếu, vd: Khai trương giảm 20%">
        <Input value={form.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
      </Field>
      <Field label="Giảm theo">
        <Segmented
          value={form.kind}
          onChange={(k) => set('kind', k)}
          items={[
            { id: 'percent', label: 'Phần trăm' },
            { id: 'amount', label: 'Số tiền' },
          ]}
        />
      </Field>
      {form.kind === 'percent' ? (
        <Field label="Giảm (%)">
          <NumberInput value={form.value} min={1} max={100} onChange={(v) => set('value', v)} />
        </Field>
      ) : (
        <Field label="Giảm (đồng)">
          <MoneyInput value={form.value} onChange={(v) => set('value', v)} />
        </Field>
      )}
      {form.kind === 'percent' && (
        <Field label="Giảm tối đa" hint="0 = không giới hạn">
          <MoneyInput value={form.maxDiscount} onChange={(v) => set('maxDiscount', v)} />
        </Field>
      )}
      <Field label="Đơn tối thiểu" hint="0 = mọi đơn">
        <MoneyInput value={form.minOrder} onChange={(v) => set('minOrder', v)} />
      </Field>
      <Field label="Từ ngày" hint="Bỏ trống = dùng ngay">
        <Input type="date" value={form.startsOn ?? ''} onChange={(e) => set('startsOn', e.target.value || null)} />
      </Field>
      <Field label="Đến hết ngày" hint="Bỏ trống = không hết hạn">
        <Input type="date" value={form.endsOn ?? ''} onChange={(e) => set('endsOn', e.target.value || null)} />
      </Field>
      <Field label="Số lượt dùng" hint={usageHint}>
        <NumberInput value={form.usageLimit} onChange={(v) => set('usageLimit', v)} />
      </Field>
    </FormGrid>
  );
}

type Mode = VoucherIssueInput['mode'];

interface IssueProps {
  /** Mở từ hồ sơ khách: tặng riêng những khách này. */
  customerIds?: string[];
  customerLabel?: string;
  onClose: () => void;
  onIssued: (list: Voucher[]) => void;
}

/** Phát hành voucher: một mã chung, nhiều mã dùng một lần (in phát tận tay), hoặc tặng riêng từng khách. */
export function IssueVoucherModal({ customerIds, customerLabel, onClose, onIssued }: IssueProps) {
  const toast = useToast();
  const { settings } = useShopSettings();
  const tiers = settings?.loyalty.enabled ? settings.loyalty.tiers : [];
  const [mode, setMode] = useState<Mode>(customerIds ? 'customers' : 'single');
  const [form, setForm] = useState<Common>({ ...EMPTY, usageLimit: customerIds ? 1 : 0 });
  const [code, setCode] = useState('');
  const [count, setCount] = useState(20);
  const [prefix, setPrefix] = useState('');
  /** Tặng khách: '' = mọi khách đã có, tên hạng = khách hạng đó. */
  const [audience, setAudience] = useState('');
  const [audienceIds, setAudienceIds] = useState<string[]>(customerIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [issued, setIssued] = useState<Voucher[] | null>(null);
  const [printing, setPrinting] = useState(false);

  const set = <K extends keyof Common>(k: K, v: Common[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };

  // Tặng theo hạng / mọi khách (không mở từ hồ sơ một khách)
  useEffect(() => {
    if (customerIds || mode !== 'customers') return;
    void window.pos.customers.list({ limit: 1000 }).then((list) => setAudienceIds(list.filter((m) => !audience || m.tier?.name === audience).map((m) => m.customer.id)));
  }, [customerIds, mode, audience]);

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const list = await window.pos.vouchers.issue({ ...form, mode, code, count, prefix, customerIds: audienceIds });
      toast.success(`Đã phát hành ${list.length} voucher`);
      setIssued(list);
      onIssued(list);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const print = async (list: Voucher[]) => {
    setPrinting(true);
    try {
      const n = await window.pos.printer.printVouchers(list.slice(0, 200).map((v) => v.id));
      toast.success(`Đã gửi in ${n} phiếu`);
    } catch (e) {
      toast.error('Không in được', (e as Error).message);
    } finally {
      setPrinting(false);
    }
  };

  if (issued) {
    return (
      <Modal
        title="Đã phát hành voucher"
        size="sm"
        onClose={onClose}
        footer={
          <>
            <Button icon={Printer} loading={printing} onClick={() => void print(issued)}>
              In {Math.min(issued.length, 200)} phiếu
            </Button>
            <span className="spacer" />
            <Button variant="primary" onClick={onClose}>
              Xong
            </Button>
          </>
        }
      >
        <Stack gap={10}>
          <div>
            <b>{issued[0]?.name}</b> · {issued[0] && voucherLabel(issued[0])}
          </div>
          {issued.length === 1 ? (
            <div className="voucher-big-code mono">{issued[0]!.code}</div>
          ) : (
            <div className="voucher-codes mono">{issued.map((v) => v.code).join('  ·  ')}</div>
          )}
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Khách đưa mã (hoặc QR trên phiếu in) khi thanh toán — thu ngân nhập ở ô "Mã giảm giá" hoặc quét ở ô tìm sản phẩm.
          </p>
        </Stack>
      </Modal>
    );
  }

  return (
    <Modal
      title="Phát hành voucher"
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>Huỷ</Button>
          <span className="spacer" />
          <Button variant="primary" icon={Send} loading={saving} type="submit">
            Phát hành{mode === 'many' ? ` ${count} mã` : mode === 'customers' ? ` cho ${audienceIds.length} khách` : ''}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {!customerIds && (
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m);
              // Mã chung mặc định không giới hạn lượt; mã sinh tự động mặc định dùng 1 lần
              set('usageLimit', m === 'single' ? 0 : 1);
            }}
            items={[
              { id: 'single', label: 'Một mã chung' },
              { id: 'many', label: 'Nhiều mã dùng 1 lần' },
              { id: 'customers', label: 'Tặng khách hàng' },
            ]}
          />
        )}
        {error && <Alert>{error}</Alert>}

        {mode === 'single' && (
          <Field label="Mã voucher" required hint="Khách đọc / gõ mã này, vd KHAITRUONG, GIAM20K">
            <Input className="mono" value={code} maxLength={24} onChange={(e) => (setCode(e.target.value.toUpperCase()), setError(null))} />
          </Field>
        )}
        {mode === 'many' && (
          <FormGrid>
            <Field label="Số mã" hint="Tối đa 1000; in ra phát tận tay khách">
              <NumberInput value={count} min={1} max={1000} onChange={setCount} />
            </Field>
            <Field label="Tiền tố mã" hint={`Mã dạng ${prefix ? prefix.toUpperCase() + '-' : ''}K7PX2Q`}>
              <Input className="mono" value={prefix} maxLength={10} placeholder="Vd: TET" onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
            </Field>
          </FormGrid>
        )}
        {mode === 'customers' &&
          (customerIds ? (
            <Alert tone="info">Tặng riêng {customerLabel ?? `${customerIds.length} khách`} — mỗi khách một mã, chỉ khách đó dùng được.</Alert>
          ) : (
            <FormGrid>
              <Field label="Tặng cho" hint={`${audienceIds.length} khách — mỗi khách một mã riêng`}>
                <Select value={audience} onChange={(e) => setAudience(e.target.value)}>
                  <option value="">Mọi khách hàng</option>
                  {tiers.map((t) => (
                    <option key={t.name} value={t.name}>
                      Khách hạng {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tiền tố mã">
                <Input className="mono" value={prefix} maxLength={10} placeholder="Vd: SN" onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
              </Field>
            </FormGrid>
          ))}

        <VoucherFields form={form} set={set} usageHint={mode === 'single' ? '0 = không giới hạn' : 'Mỗi mã dùng mấy lần (mặc định 1)'} />
        {form.value > 0 && (
          <Alert tone="info">
            {voucherLabel(form)}
            {form.kind === 'percent' && form.maxDiscount === 0 && ' — nên đặt "Giảm tối đa" để tránh đơn lớn bị giảm quá nhiều'}
          </Alert>
        )}
      </Stack>
    </Modal>
  );
}

/** Sửa một voucher: đổi tên / hạn / số lượt, tắt mở, xoá (chưa ai dùng), in phiếu. */
export function VoucherEditModal({ voucher, onClose, onChanged }: { voucher: Voucher; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<Common>({
    name: voucher.name,
    kind: voucher.kind,
    value: voucher.value,
    maxDiscount: voucher.maxDiscount,
    minOrder: voucher.minOrder,
    startsOn: voucher.startsOn,
    endsOn: voucher.endsOn,
    usageLimit: voucher.usageLimit,
    isActive: voucher.isActive,
    note: voucher.note,
  });
  const [code, setCode] = useState(voucher.code);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const used = voucher.usedCount > 0;
  const set = <K extends keyof Common>(k: K, v: Common[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    try {
      await window.pos.vouchers.save(voucher.id, { ...form, code, customerId: voucher.customerId });
      toast.success('Đã lưu voucher');
      onChanged();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Xoá voucher ${voucher.code}?`)) return;
    try {
      await window.pos.vouchers.remove(voucher.id);
      onChanged();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const print = async () => {
    setPrinting(true);
    try {
      await window.pos.printer.printVouchers([voucher.id]);
    } catch (e) {
      toast.error('Không in được', (e as Error).message);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Modal
      title={`Voucher ${voucher.code}`}
      subtitle={`Đã dùng ${voucher.usedCount}${voucher.usageLimit ? ` / ${voucher.usageLimit}` : ''} lượt${voucher.customerName ? ` · dành cho ${voucher.customerName}` : ''}`}
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        <>
          {!used && (
            <Button variant="danger-ghost" icon={Trash2} onClick={() => void remove()}>
              Xoá
            </Button>
          )}
          <Button icon={Printer} loading={printing} onClick={() => void print()}>
            In phiếu
          </Button>
          <span className="spacer" />
          <Button onClick={onClose}>Đóng</Button>
          <Button variant="primary" icon={Save} loading={saving} type="submit">
            Lưu
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        {used && <Alert tone="info">Voucher đã có khách dùng — không đổi được mã và mức giảm; vẫn đổi được tên, hạn, số lượt hoặc tắt.</Alert>}
        <Field label="Mã voucher">
          <Input className="mono" value={code} disabled={used} maxLength={24} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
        <VoucherFields form={form} set={set} usageHint="0 = không giới hạn" />
        <Checkbox checked={form.isActive} onChange={(v) => set('isActive', v)} label="Đang áp dụng (bỏ chọn để tắt mã)" />
        {voucher.usedCount > 0 && voucher.kind === 'amount' && (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Đã giảm khoảng {formatVnd(voucher.value * voucher.usedCount)} ₫ qua {voucher.usedCount} đơn.
          </p>
        )}
      </Stack>
    </Modal>
  );
}
