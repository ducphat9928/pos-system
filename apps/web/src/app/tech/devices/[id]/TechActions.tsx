'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { MessageSquarePlus, PackageCheck, Wrench } from 'lucide-react';
import { Alert, Button, Field, Modal, MoneyInput, Select, Stack, Textarea, useFieldErrors, useToast } from '@pos/ui';
import { PhotoUploadButton } from '@/components/DevicePhotos';
import type { Device } from '@/lib/types';
import { addDeviceNote, deviceWarrantyIn, deviceWarrantyOut } from '../../../actions';

type Kind = 'in' | 'out' | 'note';
const TITLE: Record<Kind, string> = { in: 'Nhận máy bảo hành', out: 'Trả máy cho shop', note: 'Ghi chú' };

/** Nút lớn cho thao tác bằng ngón tay: chụp ảnh, nhận / trả bảo hành, ghi chú. */
export function TechActions({ device, stock }: { device: Device; stock: Device[] }) {
  const toast = useToast();
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
  const [note, setNote] = useState('');
  const [loanId, setLoanId] = useState('');
  const [fee, setFee] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'note' | 'repairFee' | 'loanDeviceId'>();
  const [pending, start] = useTransition();
  const inWarranty = !!device.warrantyUntil && Date.parse(device.warrantyUntil) > Date.now();

  const open = (k: Kind) => {
    setKind(k);
    setNote('');
    setLoanId('');
    setFee(0);
    setError(null);
    fe.setErrors({});
  };

  const submit = () =>
    start(async () => {
      setError(null);
      if (!fe.check({ note: kind === 'note' && !note.trim() && 'Nhập nội dung ghi chú' })) return;
      const r =
        kind === 'in' ? await deviceWarrantyIn(device.id, note, loanId || null) : kind === 'out' ? await deviceWarrantyOut(device.id, note, fee) : await addDeviceNote(device.id, note);
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success(kind === 'in' ? 'Đã nhận máy bảo hành' : kind === 'out' ? 'Đã trả máy cho shop' : 'Đã lưu ghi chú');
      setKind(null);
      router.refresh();
    });

  return (
    <>
      <div className="tech-actions">
        <PhotoUploadButton deviceId={device.id} size="lg" block />
        {device.status === 'installed' && device.ownership === 'sold' && (
          <Button variant="primary" size="lg" block icon={Wrench} onClick={() => open('in')}>
            Nhận bảo hành
          </Button>
        )}
        {device.status === 'repairing' && (
          <Button variant="primary" size="lg" block icon={PackageCheck} onClick={() => open('out')}>
            Trả máy cho shop
          </Button>
        )}
        <Button size="lg" block icon={MessageSquarePlus} onClick={() => open('note')}>
          Ghi chú
        </Button>
      </div>

      {kind && (
        <Modal
          title={TITLE[kind]}
          subtitle={`${device.brand} ${device.model} · ${device.serial}`}
          size="sm"
          dismissable={false}
          onClose={() => setKind(null)}
          onSubmit={submit}
          footer={
            <Button type="submit" variant="primary" size="lg" block loading={pending}>
              Xác nhận
            </Button>
          }
        >
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            {kind === 'in' && (
              <>
                <Alert tone={inWarranty ? 'success' : 'warning'}>{inWarranty ? 'Máy còn bảo hành.' : 'Máy đã hết bảo hành — sửa có thu phí (nhập lúc trả máy).'}</Alert>
                <Field label="Cho shop mượn máy khác (không bắt buộc)" error={fe.errors.loanDeviceId}>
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
                    Thu hồi máy mượn <b className="mono">{device.loanDeviceSerial}</b> về kho.
                  </Alert>
                )}
                <Field label="Phí sửa chữa" error={fe.errors.repairFee} hint="Để 0 nếu miễn phí. Có phí → tạo hoá đơn cho shop.">
                  <MoneyInput value={fee} onChange={setFee} />
                </Field>
              </>
            )}
            <Field label={kind === 'note' ? 'Nội dung' : 'Ghi chú (lỗi, linh kiện thay…)'} required={kind === 'note'} error={fe.errors.note}>
              <Textarea
                rows={3}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  fe.clear('note');
                }}
              />
            </Field>
          </Stack>
        </Modal>
      )}
    </>
  );
}
