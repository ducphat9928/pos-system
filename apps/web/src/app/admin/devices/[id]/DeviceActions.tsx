'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, MessageSquarePlus, PackageCheck, Wrench } from 'lucide-react';
import { Alert, Button, Field, Input, Modal, MoneyInput, Select, Stack, Textarea, useToast } from '@pos/ui';
import type { Device } from '@/lib/types';
import { addDeviceNote, deviceWarrantyIn, deviceWarrantyOut, disposeDevice } from '../../../actions';

type Kind = 'in' | 'out' | 'dispose' | 'note';

/** Các thao tác theo trạng thái máy. Máy cho mượn được thu hồi tự động khi trả máy bảo hành. */
export function DeviceActions({ device, stock }: { device: Device; stock: Device[] }) {
  const toast = useToast();
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
  const [note, setNote] = useState('');
  const [loanId, setLoanId] = useState('');
  const [fee, setFee] = useState(0);
  const [to, setTo] = useState<'returned' | 'retired'>('returned');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const inWarranty = !!device.warrantyUntil && Date.parse(device.warrantyUntil) > Date.now();

  const openModal = (k: Kind) => {
    setKind(k);
    setNote('');
    setError(null);
    setFee(0);
    setLoanId('');
  };

  const submit = () =>
    start(async () => {
      setError(null);
      if (kind === 'in') {
        const r = await deviceWarrantyIn(device.id, note, loanId || null);
        if (!r.ok) return setError(r.error);
        toast.success('Đã nhận máy bảo hành', loanId ? 'Đã ghi nhận máy cho mượn' : undefined);
      } else if (kind === 'out') {
        const r = await deviceWarrantyOut(device.id, note, fee);
        if (!r.ok) return setError(r.error);
        toast.success('Đã trả máy cho shop', r.invoice ? `Hoá đơn phí sửa ${r.invoice.code}` : undefined);
        if (r.invoice) router.push(`/admin/invoices/${r.invoice.id}`);
      } else if (kind === 'dispose') {
        const r = await disposeDevice(device.id, to, note);
        if (!r.ok) return setError(r.error);
        toast.success(to === 'returned' ? 'Đã trả nhà phân phối' : 'Đã thanh lý');
      } else if (kind === 'note') {
        const r = await addDeviceNote(device.id, note);
        if (!r.ok) return setError(r.error);
      }
      setKind(null);
    });

  const titles: Record<Kind, string> = {
    in: 'Nhận máy bảo hành',
    out: 'Trả máy cho shop',
    dispose: 'Xuất khỏi kho',
    note: 'Thêm ghi chú',
  };

  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button icon={MessageSquarePlus} onClick={() => openModal('note')}>
          Ghi chú
        </Button>
        {device.status === 'in_stock' && (
          <Button icon={Archive} onClick={() => openModal('dispose')}>
            Trả NPP / thanh lý
          </Button>
        )}
        {device.status === 'installed' && device.ownership === 'sold' && (
          <Button variant="primary" icon={Wrench} onClick={() => openModal('in')}>
            Nhận bảo hành
          </Button>
        )}
        {device.status === 'repairing' && (
          <Button variant="primary" icon={PackageCheck} onClick={() => openModal('out')}>
            Trả máy cho shop
          </Button>
        )}
      </div>

      {kind && (
        <Modal
          title={titles[kind]}
          subtitle={`${device.brand} ${device.model} · ${device.serial}`}
          size="md"
          dismissable={false}
          onClose={() => setKind(null)}
          onSubmit={submit}
          footer={
            <>
              <Button variant="ghost" onClick={() => setKind(null)}>
                Huỷ
              </Button>
              <Button type="submit" variant="primary" loading={pending} disabled={kind === 'note' && !note.trim()}>
                Xác nhận
              </Button>
            </>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            {kind === 'in' && (
              <>
                <Alert tone={inWarranty ? 'success' : 'warning'}>
                  {inWarranty
                    ? 'Máy còn bảo hành — lỗi kỹ thuật gửi thẳng trung tâm bảo hành hãng.'
                    : 'Máy đã hết bảo hành — sửa có thu phí (nhập phí lúc trả máy).'}
                </Alert>
                <Field label="Cho shop mượn máy khác trong lúc sửa (không bắt buộc)">
                  <Select value={loanId} onChange={(e) => setLoanId(e.target.value)}>
                    <option value="">— Không cho mượn —</option>
                    {stock.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.serial} · {d.brand} {d.model}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            {kind === 'out' && (
              <>
                {device.loanDeviceSerial && (
                  <Alert tone="info">
                    Máy cho mượn <b className="mono">{device.loanDeviceSerial}</b> sẽ được thu hồi về kho.
                  </Alert>
                )}
                <Field label="Phí sửa chữa" hint="Lỗi do người dùng (cháy đầu in, rơi vỡ…) hoặc hết bảo hành → tạo hoá đơn. Để 0 nếu miễn phí.">
                  <MoneyInput value={fee} onChange={setFee} />
                </Field>
              </>
            )}
            {kind === 'dispose' && (
              <Field label="Hình thức">
                <Select value={to} onChange={(e) => setTo(e.target.value as 'returned' | 'retired')}>
                  <option value="returned">Trả nhà phân phối (máy lỗi mới nhập)</option>
                  <option value="retired">Thanh lý / hỏng không sửa</option>
                </Select>
              </Field>
            )}
            <Field label={kind === 'in' ? 'Tình trạng lỗi' : kind === 'out' ? 'Đã sửa / thay gì' : 'Ghi chú'}>
              {kind === 'note' ? (
                <Textarea autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              ) : (
                <Input autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
              )}
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}
