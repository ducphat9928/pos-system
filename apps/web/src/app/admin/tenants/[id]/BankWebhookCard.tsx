'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, Landmark, RefreshCw, Unplug } from 'lucide-react';
import { Alert, Badge, Button, Card, Field, FormGrid, Input, Modal, MoneyInput, Segmented, Stack, useToast } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { BANK_BILLING_MODE, BANK_SOURCE, type BankBillingMode, type ShopBankBilling, type ShopBankEvent, type ShopBankSource, type ShopBankWebhook } from '@/lib/types';
import { deleteShopBankBilling, disableShopBankWebhook, issueShopBankWebhook, setShopBankBilling, switchToAndroidBankSource } from '../../../actions';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const fmt = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : '—');
/** "2026-11-01" → "11/2026" */
const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const nextMonthOf = (m: string) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`;
};

/**
 * Cách thu phí kết nối ngân hàng + loa đọc tiền của shop (trả sau, hoá đơn INV… tạo đầu tháng sau):
 * shop ít giao dịch → theo lượt; shop đông → trọn gói tháng. Đổi chế độ khi đang thu → áp từ tháng sau.
 */
function BankBillingSection({ tenantId, billing }: { tenantId: string; billing: ShopBankBilling }) {
  const toast = useToast();
  const [mode, setMode] = useState<BankBillingMode>(billing.nextMode ?? billing.mode ?? 'per_use');
  const [monthlyFee, setMonthlyFee] = useState(billing.monthlyFee);
  const [perUseFee, setPerUseFee] = useState(billing.perUseFee);
  const [confirmOff, setConfirmOff] = useState(false);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await setShopBankBilling(tenantId, { mode, monthlyFee, perUseFee });
      if (r.ok) toast.success(r.message ?? 'Đã lưu');
      else toast.error('Không lưu được', r.error);
    });
  const off = () =>
    start(async () => {
      setConfirmOff(false);
      const r = await deleteShopBankBilling(tenantId);
      if (r.ok) toast.success(r.message ?? 'Đã tắt');
      else toast.error('Không tắt được', r.error);
    });

  const changesMode = billing.mode !== null && mode !== billing.mode;
  const fee = mode === 'monthly' ? monthlyFee : perUseFee;

  return (
    <Stack gap={12}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="ui-field__label" style={{ margin: 0 }}>
          Thu phí dịch vụ {billing.mode ? <Badge tone="success">{BANK_BILLING_MODE[billing.mode]}</Badge> : <Badge tone="neutral">Chưa thu</Badge>}
        </span>
        <Segmented<BankBillingMode>
          value={mode}
          onChange={setMode}
          items={[
            { id: 'monthly', label: 'Theo tháng' },
            { id: 'per_use', label: 'Theo lượt' },
          ]}
        />
      </div>
      <FormGrid>
        <Field label="Phí trọn gói / tháng">
          <MoneyInput value={monthlyFee} onChange={setMonthlyFee} disabled={mode !== 'monthly'} />
        </Field>
        <Field label="Phí mỗi lượt tiền vào">
          <MoneyInput value={perUseFee} onChange={setPerUseFee} disabled={mode !== 'per_use'} />
        </Field>
      </FormGrid>
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        Tháng {monthLabel(billing.month)}: <b>{billing.uses.toLocaleString('vi-VN')}</b> lượt tiền vào
        {billing.mode && (
          <>
            {' '}
            · dự kiến <b>{formatVnd(billing.estimate)}đ</b>
          </>
        )}
        . Mỗi giao dịch tiền vào tính một lượt (nhiều máy cùng đọc vẫn một lượt). Hoá đơn tạo đầu tháng sau, hạn 7 ngày.
      </p>
      {billing.nextMode && billing.nextFrom && (
        <Alert tone="info">
          Đã hẹn chuyển sang <b>{BANK_BILLING_MODE[billing.nextMode]}</b> từ tháng {monthLabel(billing.nextFrom)}.
        </Alert>
      )}
      {changesMode && (
        <Alert tone="warning">
          Đổi chế độ áp từ tháng {monthLabel(nextMonthOf(billing.month))} — tháng {monthLabel(billing.month)} vẫn tính {BANK_BILLING_MODE[billing.mode!].toLowerCase()}. Đơn
          giá mới áp ngay cho tháng này.
        </Alert>
      )}
      {fee === 0 && <Alert tone="warning">Đơn giá 0đ → không tạo hoá đơn.</Alert>}
      <div className="row" style={{ gap: 6 }}>
        <Button size="sm" variant="primary" loading={pending} onClick={save}>
          {billing.mode ? 'Lưu' : 'Bắt đầu thu phí'}
        </Button>
        {billing.mode && (
          <Button size="sm" variant="ghost" onClick={() => setConfirmOff(true)}>
            Thôi thu phí
          </Button>
        )}
      </div>

      {confirmOff && (
        <Modal
          title="Thôi thu phí loa đọc tiền?"
          size="sm"
          onClose={() => setConfirmOff(false)}
          footer={
            <>
              <Button onClick={() => setConfirmOff(false)}>Huỷ</Button>
              <Button variant="danger" loading={pending} onClick={off}>
                Thôi thu phí
              </Button>
            </>
          }
        >
          <p>Các tháng đã qua vẫn được chốt hoá đơn; tháng {monthLabel(billing.month)} đang dùng dở sẽ không thu. Webhook vẫn chạy bình thường.</p>
        </Modal>
      )}
    </Stack>
  );
}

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
  billing,
  planAllows,
}: {
  tenantId: string;
  webhook: ShopBankWebhook;
  events: ShopBankEvent[];
  billing: ShopBankBilling;
  /** Gói hiện tại có features.bankWebhook — không có thì máy POS không nhận tiền vào. */
  planAllows: boolean;
}) {
  const toast = useToast();
  const [issued, setIssued] = useState<{ apiKey: string; url: string } | null>(null);
  const [confirm, setConfirm] = useState<'reissue' | 'disable' | 'toSepay' | 'toAndroid' | null>(null);
  const [source, setSource] = useState<ShopBankSource>('sepay');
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
  const android = () =>
    start(async () => {
      setConfirm(null);
      const r = await switchToAndroidBankSource(tenantId);
      if (r.ok) toast.success(r.message ?? 'Đã chuyển');
      else toast.error('Không chuyển được', r.error);
    });
  const pickSource = (v: ShopBankSource) => {
    if (!webhook.configured) setSource(v);
    else if (v !== webhook.provider) setConfirm(v === 'sepay' ? 'toSepay' : 'toAndroid');
  };
  const isAndroid = webhook.provider === 'android_notify';

  const confirmText = {
    reissue: { title: 'Cấp lại API key?', ok: 'Cấp key mới', run: issue, body: 'Key cũ ngừng hoạt động ngay. Phải dán key mới vào SePay của shop, nếu không máy POS sẽ không nhận được tiền vào.' },
    disable: { title: 'Tắt nhận tiền tự động?', ok: 'Tắt', run: disable, body: 'Máy POS của shop sẽ không còn tự xác nhận đơn chuyển khoản; nhân viên phải bấm “Đã nhận tiền” bằng tay.' },
    toSepay: { title: 'Chuyển sang SePay?', ok: 'Cấp key SePay', run: issue, body: 'Máy Android ngừng gửi thông báo MB. Cấp API key mới — phải dán vào webhook trên my.sepay.vn của shop.' },
    toAndroid: {
      title: 'Chuyển sang máy Android (thông báo MB)?',
      ok: 'Chuyển',
      run: android,
      body: 'API key SePay hiện tại hết tác dụng ngay. Máy Android của shop đăng nhập app MB Bank, bật thông báo biến động số dư và cấp quyền “Đọc thông báo” trong app bán hàng.',
    },
  } as const;

  return (
    <Card
      title={
        <span className="row">
          <Landmark size={17} /> Kết nối ngân hàng
        </span>
      }
      description="Tự xác nhận đơn chuyển khoản trên máy POS + loa đọc tiền"
      actions={
        webhook.configured ? (
          <div className="row" style={{ gap: 6 }}>
            {!isAndroid && (
              <Button size="sm" icon={RefreshCw} loading={pending} onClick={() => setConfirm('reissue')}>
                Cấp lại key
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={Unplug} onClick={() => setConfirm('disable')}>
              Tắt
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="primary" icon={Landmark} loading={pending} onClick={source === 'sepay' ? issue : android}>
            Bật
          </Button>
        )
      }
    >
      {!planAllows && (
        <Alert tone="warning" className="mb">
          Gói hiện tại của shop không có tự xác nhận đơn qua webhook — máy POS sẽ không nhận tiền vào. Nâng lên gói có tính năng “Webhook ngân hàng”.
        </Alert>
      )}
      <div className="row mb" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="ui-field__label" style={{ margin: 0 }}>
          Nguồn nhận tiền
        </span>
        <Segmented<ShopBankSource>
          value={webhook.provider ?? source}
          onChange={pickSource}
          items={[
            { id: 'sepay', label: BANK_SOURCE.sepay },
            { id: 'android_notify', label: BANK_SOURCE.android_notify },
          ]}
        />
      </div>
      {webhook.configured ? (
        <Stack gap={12}>
          <dl className="kv">
            <dt>Trạng thái</dt>
            <dd>
              <Badge tone="success">Đang bật</Badge>{' '}
              {isAndroid ? <span className="muted">máy Android đọc thông báo app MB Bank</span> : <span className="muted mono">key …{webhook.keyHint}</span>}
            </dd>
            <dt>{isAndroid ? 'Bật lúc' : 'Cấp lúc'}</dt>
            <dd>{fmt(webhook.createdAt)}</dd>
            <dt>Nhận lần cuối</dt>
            <dd>{webhook.lastEventAt ? fmt(webhook.lastEventAt) : <span className="muted">chưa nhận giao dịch nào</span>}</dd>
          </dl>
          {isAndroid && (
            <Alert tone="info">
              Một máy Android ở quầy (cài app bán hàng bản APK, đã đăng nhập shop) đăng nhập app MB Bank tài khoản nhận tiền bán hàng và bật thông báo biến động số dư. Trong
              app bán hàng: Thêm → Nhận tiền từ thông báo MB → cấp quyền “Đọc thông báo”. Máy phải luôn bật, có mạng và được chạy nền. Khách sửa nội dung chuyển khoản thì
              loa vẫn đọc nhưng đơn phải bấm “Đã nhận tiền” tay.
            </Alert>
          )}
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
          Chưa bật. SePay: shop đăng ký SePay (có phí theo gói SePay), dán URL + key vào webhook. Máy Android: miễn phí, một máy Android ở quầy đọc thông báo app MB Bank.
          Khi bật, khách quét VietQR trả tiền đơn hàng → máy POS tự chuyển đơn sang “Đã thanh toán” và đọc “Đã nhận … đồng”, không cần bấm tay.
        </p>
      )}
      {(webhook.configured || billing.mode) && (
        <div style={{ borderTop: '1px solid var(--border)', marginTop: 14, paddingTop: 14 }}>
          <BankBillingSection tenantId={tenantId} billing={billing} />
        </div>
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
          title={confirmText[confirm].title}
          size="sm"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Huỷ</Button>
              <Button variant="danger" loading={pending} onClick={confirmText[confirm].run}>
                {confirmText[confirm].ok}
              </Button>
            </>
          }
        >
          <p>{confirmText[confirm].body}</p>
        </Modal>
      )}
    </Card>
  );
}
