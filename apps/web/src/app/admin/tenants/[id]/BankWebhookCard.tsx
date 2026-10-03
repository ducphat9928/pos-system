'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, Landmark, RefreshCw, Unplug } from 'lucide-react';
import { Alert, Badge, Button, Card, Field, Input, Modal, Stack, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import type { ShopBankEvent, ShopBankWebhook } from '@/lib/types';
import { disableShopBankWebhook, issueShopBankWebhook } from '../../../actions';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const fmt = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : '—');

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label}>
      <div className="row" style={{ gap: 6 }}>
        <Input readOnly className="mono" value={value} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1 }} />
        <Button icon={copied ? Check : Copy} onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}>
          {copied ? 'Đã chép' : 'Chép'}
        </Button>
      </div>
    </Field>
  );
}

/**
 * Webhook ngân hàng của shop: tiền khách chuyển vào tài khoản bán hàng → máy POS tự xác nhận đơn + loa đọc tiền.
 * Shop tự đăng ký SePay cho tài khoản của mình rồi dán URL + API key này vào phần Webhook.
 */
export function BankWebhookCard({
  tenantId,
  webhook,
  events,
  planAllows,
}: {
  tenantId: string;
  webhook: ShopBankWebhook;
  events: ShopBankEvent[];
  /** Gói hiện tại có features.bankWebhook — không có thì máy POS không nhận tiền vào. */
  planAllows: boolean;
}) {
  const toast = useToast();
  const [issued, setIssued] = useState<{ apiKey: string; url: string } | null>(null);
  const [confirm, setConfirm] = useState<'reissue' | 'disable' | null>(null);
  const [pending, start] = useTransition();

  const issue = () =>
    start(async () => {
      setConfirm(null);
      const r = await issueShopBankWebhook(tenantId);
      if (r.ok) setIssued(r);
      else toast.error('Không cấp được key', r.error);
    });
  const disable = () =>
    start(async () => {
      setConfirm(null);
      const r = await disableShopBankWebhook(tenantId);
      if (r.ok) toast.success(r.message ?? 'Đã tắt');
      else toast.error('Không tắt được', r.error);
    });

  return (
    <Card
      title={
        <span className="row">
          <Landmark size={17} /> Webhook ngân hàng
        </span>
      }
      description="Tự xác nhận đơn chuyển khoản trên máy POS + loa đọc tiền"
      actions={
        webhook.configured ? (
          <div className="row" style={{ gap: 6 }}>
            <Button size="sm" icon={RefreshCw} loading={pending} onClick={() => setConfirm('reissue')}>
              Cấp lại key
            </Button>
            <Button size="sm" variant="ghost" icon={Unplug} onClick={() => setConfirm('disable')}>
              Tắt
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="primary" icon={Landmark} loading={pending} onClick={issue}>
            Bật webhook
          </Button>
        )
      }
    >
      {!planAllows && (
        <Alert tone="warning" className="mb">
          Gói hiện tại của shop không có tự xác nhận đơn qua webhook — máy POS sẽ không nhận tiền vào. Nâng lên gói có tính năng “Webhook ngân hàng”.
        </Alert>
      )}
      {webhook.configured ? (
        <Stack gap={12}>
          <dl className="kv">
            <dt>Trạng thái</dt>
            <dd>
              <Badge tone="success">Đang bật</Badge> <span className="muted mono">key …{webhook.keyHint}</span>
            </dd>
            <dt>Cấp lúc</dt>
            <dd>{fmt(webhook.createdAt)}</dd>
            <dt>Nhận lần cuối</dt>
            <dd>{webhook.lastEventAt ? fmt(webhook.lastEventAt) : <span className="muted">chưa nhận giao dịch nào</span>}</dd>
          </dl>
          {events.length > 0 && (
            <div>
              <span className="ui-field__label">Tiền vào gần đây</span>
              <ul className="invoice-mini">
                {events.slice(0, 5).map((e) => (
                  <li key={e.id}>
                    <span className="mono">{e.orderCode ?? '—'}</span>
                    <span className="num">{formatVnd(e.amount)}đ</span>
                    <span className="muted" style={{ fontSize: 12.5 }}>
                      {fmt(e.transactedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Stack>
      ) : (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Chưa bật. Khi bật, khách quét VietQR trả tiền đơn hàng → máy POS tự chuyển đơn sang “Đã thanh toán” và đọc “Đã nhận … đồng”, không cần bấm tay.
        </p>
      )}

      {issued && (
        <Modal title="Webhook ngân hàng của shop" subtitle="API key chỉ hiện một lần — chép ngay" size="md" onClose={() => setIssued(null)}>
          <Stack gap={14}>
            <CopyField label="URL webhook" value={issued.url} />
            <CopyField label="API key" value={issued.apiKey} />
            <Alert tone="info">
              Trên my.sepay.vn (tài khoản SePay của shop, liên kết tài khoản ngân hàng nhận tiền bán hàng): Tích hợp Webhooks → Thêm webhook → sự kiện “Có tiền vào” → dán URL
              trên → Kiểu chứng thực “API Key” → dán API key. Tài khoản ngân hàng này phải trùng tài khoản đã cài trong app POS (Cài đặt → Thanh toán).
            </Alert>
          </Stack>
        </Modal>
      )}

      {confirm && (
        <Modal
          title={confirm === 'reissue' ? 'Cấp lại API key?' : 'Tắt webhook ngân hàng?'}
          size="sm"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Huỷ</Button>
              <Button variant="danger" loading={pending} onClick={confirm === 'reissue' ? issue : disable}>
                {confirm === 'reissue' ? 'Cấp key mới' : 'Tắt webhook'}
              </Button>
            </>
          }
        >
          <p>
            {confirm === 'reissue'
              ? 'Key cũ ngừng hoạt động ngay. Phải dán key mới vào SePay của shop, nếu không máy POS sẽ không nhận được tiền vào.'
              : 'Máy POS của shop sẽ không còn tự xác nhận đơn chuyển khoản; nhân viên phải bấm “Đã nhận tiền” bằng tay.'}
          </p>
        </Modal>
      )}
    </Card>
  );
}
