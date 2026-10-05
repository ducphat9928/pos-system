'use client';

import { useState, useTransition } from 'react';
import { Plus, Trash2, Wifi } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, Modal, Stack, useFieldErrors, useToast } from '@pos/ui';
import { addNetwork, removeNetwork } from '../../actions';

export interface ShopNetwork {
  id: string;
  ip: string;
  label: string | null;
  source: 'setup' | 'portal';
  createdAt: string;
}

const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

/** Thu ngân chỉ đăng nhập app bán hàng khi máy đang dùng một trong các mạng này (backend license/network.ts). */
export function NetworksCard({ networks, currentIp }: { networks: ShopNetwork[]; currentIp: string | null }) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ ip: '', label: '' });
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<'ip'>();
  const [pending, start] = useTransition();

  const open = () => {
    setForm({ ip: currentIp ?? '', label: '' });
    setError(null);
    fe.setErrors({});
    setAdding(true);
  };

  const save = () =>
    start(async () => {
      setError(null);
      if (!fe.check({ ip: !form.ip.trim() && 'Nhập địa chỉ IP' })) return;
      const r = await addNetwork(form.ip.trim(), form.label.trim());
      if (!r.ok) return setError(r.error);
      setAdding(false);
      toast.success('Đã thêm mạng', `Thu ngân đăng nhập được khi dùng mạng ${r.ip}`);
    });

  const remove = (n: ShopNetwork) =>
    start(async () => {
      if (networks.length === 1 && !confirm('Xoá mạng cuối cùng → thu ngân đăng nhập được ở bất kỳ đâu. Tiếp tục?')) return;
      const r = await removeNetwork(n.id);
      if (r.ok) toast.success('Đã xoá mạng');
      else toast.error('Không xoá được', r.error);
    });

  return (
    <Card
      title="Mạng cửa hàng"
      description="Thu ngân chỉ đăng nhập app bán hàng khi máy đang dùng mạng (Wi-Fi / Internet) của cửa hàng. Chủ shop đăng nhập ở đâu cũng được."
      actions={
        <Button icon={Plus} onClick={open}>
          Thêm mạng
        </Button>
      }
    >
      <Stack gap={12}>
        {networks.length === 0 ? (
          <EmptyState
            icon={Wifi}
            title="Chưa giới hạn mạng"
            description="Thu ngân đang đăng nhập được ở bất kỳ đâu. Mạng tự lưu khi kích hoạt máy bán hàng đầu tiên, hoặc bấm “Thêm mạng” khi đang ở cửa hàng."
          />
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            {networks.map((n) => (
              <div key={n.id} className="row" style={{ gap: 12, justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <Wifi size={18} className="muted" />
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <strong>{n.label || 'Mạng cửa hàng'}</strong>
                      {currentIp === n.ip && <Badge tone="success">Bạn đang dùng mạng này</Badge>}
                    </div>
                    <div className="muted" style={{ fontSize: 12.5 }}>
                      <span className="mono">{n.ip}</span> · {n.source === 'setup' ? 'tự lưu khi cài đặt' : 'chủ shop thêm'} {date.format(new Date(n.createdAt))}
                    </div>
                  </div>
                </div>
                <IconButton icon={Trash2} label="Xoá mạng" onClick={() => remove(n)} disabled={pending} />
              </div>
            ))}
          </div>
        )}
        <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
          Nhà mạng có thể đổi IP khi khởi động lại modem — thu ngân sẽ thấy thông báo kèm IP mới, thêm IP đó vào đây là xong.
        </p>
      </Stack>

      {adding && (
      <Modal
        onClose={() => setAdding(false)}
        onSubmit={save}
        title="Thêm mạng cửa hàng"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Huỷ
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              Thêm
            </Button>
          </>
        }
      >
        <Stack gap={14}>
          {error && <Alert>{error}</Alert>}
          <Field
            label="Địa chỉ IP"
            required
            error={fe.errors.ip}
            hint={currentIp ? `Điền sẵn mạng bạn đang dùng (${currentIp}) — đúng khi bạn đang ở cửa hàng. Hoặc gõ IP thu ngân bị chặn báo.` : 'Gõ IP thu ngân bị chặn báo trên app.'}
          >
            <Input
              className="mono"
              placeholder="113.161.10.25"
              value={form.ip}
              onChange={(e) => {
                setForm((f) => ({ ...f, ip: e.target.value }));
                fe.clear('ip');
              }}
            />
          </Field>
          <Field label="Tên gợi nhớ">
            <Input placeholder="Wi-Fi quầy, 4G dự phòng…" maxLength={60} value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
          </Field>
        </Stack>
      </Modal>
      )}
    </Card>
  );
}
