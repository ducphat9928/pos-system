import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, QrCode } from 'lucide-react';
import { findBank } from '@pos/shared-types';
import type { PosBilling, PosInvoice } from '@shared/ipc';
import { Alert, Button, Field, formatVnd, Modal, Segmented, Select, Stack, VietQrImage } from '@pos/ui';
import { useLicense } from '../../hooks/useLicense';
import { formatDateTime } from '../../lib/format';
import './license.css';

type Cycle = 'monthly' | 'semiannual' | 'yearly';
const POLL_MS = 5_000;

/**
 * Gia hạn ngay trên app: lấy/tạo hoá đơn → hiện VietQR → khách chuyển khoản →
 * webhook gạch nợ ở máy chủ → app làm mới license (kiểm tra mỗi 5 giây) → báo thành công.
 */
export function RenewModal({ onClose }: { onClose: () => void }) {
  const { license, refresh } = useLicense();
  const [billing, setBilling] = useState<PosBilling | null>(null);
  const [needPlan, setNeedPlan] = useState(false);
  const [planCode, setPlanCode] = useState('');
  const [planError, setPlanError] = useState<string | null>(null);
  const [cycle, setCycle] = useState<Cycle>('yearly');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paidUntil, setPaidUntil] = useState<string | null>(null);
  const invoiceRef = useRef<PosInvoice | null>(null);

  const invoice = billing?.invoices[0] ?? null;
  invoiceRef.current = invoice;

  const start = useCallback(async (opts?: { planCode: string; billingCycle: Cycle }) => {
    setBusy(true);
    setError(null);
    try {
      setBilling(await window.pos.license.renew(opts));
      setNeedPlan(false);
    } catch (e) {
      const msg = (e as Error).message;
      if (/Chọn gói/.test(msg)) {
        // Đang dùng thử, chưa có hoá đơn → cho chọn gói.
        const b = await window.pos.license.billing();
        setBilling(b);
        setNeedPlan(true);
        setPlanCode(b.plans?.find((p) => p.vertical === 'retail')?.code ?? '');
      } else setError(msg);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void start();
  }, [start]);

  // Chờ tiền về: hoá đơn biến khỏi danh sách "đang mở" = đã thanh toán.
  useEffect(() => {
    if (!invoice || paidUntil) return;
    const check = async () => {
      try {
        const b = await window.pos.license.billing();
        if (!b.invoices.some((i) => i.id === invoiceRef.current?.id)) {
          await refresh();
          const s = await window.pos.license.get();
          setPaidUntil(s.status === 'active' ? s.claims.periodEnd : null);
        } else setBilling(b);
      } catch {
        /* mất mạng tạm thời — thử lại lần sau */
      }
    };
    const t = setInterval(() => void check(), POLL_MS);
    // Máy chủ báo qua WebSocket ngay khi tiền về → kiểm tra liền, không đợi lượt 5 giây.
    const off = window.posEvents.onLicenseChanged(() => void check());
    return () => {
      clearInterval(t);
      off();
    };
  }, [invoice?.id, paidUntil, refresh]);

  const plans = billing?.plans?.filter((p) => p.vertical === 'retail') ?? [];
  const chosen = plans.find((p) => p.code === planCode);
  const priceOf = (c: Cycle) => (chosen ? (c === 'monthly' ? chosen.priceMonthly : c === 'semiannual' ? chosen.priceSemiannual : chosen.priceYearly) : 0);

  return (
    <Modal title="Gia hạn gói cước" subtitle={license?.status === 'active' ? license.claims.tenant.name : undefined} size="md" onClose={onClose}>
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}

        {paidUntil ? (
          <div className="renew-done">
            <CheckCircle2 size={44} />
            <h3>Đã gia hạn thành công</h3>
            <p className="muted">Sử dụng đến {formatDateTime(paidUntil)}. Cảm ơn bạn!</p>
            <Button variant="primary" onClick={onClose}>
              Đóng
            </Button>
          </div>
        ) : needPlan ? (
          <>
            <p className="muted">Bạn đang dùng thử. Chọn gói để tiếp tục sử dụng sau khi hết hạn dùng thử:</p>
            <Field label="Gói cước" required error={planError}>
              <Select
                value={planCode}
                onChange={(e) => {
                  setPlanCode(e.target.value);
                  setPlanError(null);
                }}
              >
                {plans.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name} — {formatVnd(p.priceMonthly)}đ/tháng
                  </option>
                ))}
              </Select>
            </Field>
            <Segmented
              value={cycle}
              onChange={setCycle}
              items={[
                { id: 'monthly', label: `Tháng · ${formatVnd(priceOf('monthly'))}đ` },
                { id: 'semiannual', label: `6 tháng · ${formatVnd(priceOf('semiannual'))}đ` },
                { id: 'yearly', label: `Năm · ${formatVnd(priceOf('yearly'))}đ` },
              ]}
            />
            <Button variant="primary" icon={QrCode} loading={busy}
              onClick={() => (planCode ? void start({ planCode, billingCycle: cycle }) : setPlanError('Chọn gói cước'))}
            >
              Tạo mã thanh toán {formatVnd(priceOf(cycle))}đ
            </Button>
          </>
        ) : busy && !billing ? (
          <div className="renew-done">
            <Loader2 size={28} className="ui-spin" />
          </div>
        ) : invoice ? (
          <div className="renew-pay">
            {invoice.payment ? (
              <VietQrImage
                bankBin={invoice.payment.bankBin}
                accountNo={invoice.payment.accountNo}
                amount={invoice.payment.amount}
                description={invoice.payment.description}
                size={220}
              />
            ) : null}
            <Stack gap={10}>
              <div>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  {invoice.items.map((i) => i.description).join(', ')}
                </div>
                <div className="license-days">{formatVnd(invoice.total - invoice.paidAmount)}đ</div>
                {invoice.paidAmount > 0 && <div className="muted">Đã nhận {formatVnd(invoice.paidAmount)}đ</div>}
              </div>
              {invoice.payment ? (
                <>
                  <div style={{ fontSize: 13.5 }}>
                    {findBank(invoice.payment.bankBin)?.shortName} · <span className="mono">{invoice.payment.accountNo}</span>
                    <br />
                    Nội dung: <b className="mono">{invoice.payment.description}</b>
                  </div>
                  <div className="row muted" style={{ fontSize: 13 }}>
                    <Loader2 size={15} className="ui-spin" /> Đang chờ thanh toán — tự mở khoá khi tiền về
                  </div>
                </>
              ) : (
                <Alert tone="info">
                  Nhà cung cấp chưa bật chuyển khoản tự động. Liên hệ nhà cung cấp, báo mã hoá đơn <b className="mono">{invoice.code}</b>.
                </Alert>
              )}
            </Stack>
          </div>
        ) : null}
      </Stack>
    </Modal>
  );
}
