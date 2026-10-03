'use client';

import { useState, useTransition } from 'react';
import { Check, Copy, KeyRound, MonitorSmartphone, XCircle } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, IconButton, Modal, Stack, TableWrap, useToast } from '@pos/ui';
import type { ActivationCodeInfo, PosInstallation } from '@/lib/types';
import { createActivationCode, revokeActivationCode, revokeInstallation } from '../../../actions';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const fmt = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : '—');

/** "3 phút trước", "2 ngày trước" — lần cuối máy online. */
function ago(iso: string | null): string {
  if (!iso) return 'chưa online';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 1) return 'vừa xong';
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}

function codeStatus(c: ActivationCodeInfo): { label: string; tone: 'success' | 'neutral' | 'danger' | 'primary' } {
  if (c.usedAt) return { label: `Đã dùng${c.usedBy ? ` · ${c.usedBy}` : ''}`, tone: 'success' };
  if (c.revokedAt) return { label: 'Đã huỷ', tone: 'danger' };
  if (Date.parse(c.expiresAt) < Date.now()) return { label: 'Hết hạn', tone: 'neutral' };
  return { label: 'Chờ dùng', tone: 'primary' };
}

interface Props {
  tenantId: string;
  maxDevices: number | null;
  installations: PosInstallation[];
  codes: ActivationCodeInfo[];
}

export function PosDevicesCard({ tenantId, maxDevices, installations, codes }: Props) {
  const toast = useToast();
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const active = installations.filter((i) => !i.revokedAt);

  const issue = () =>
    startTransition(async () => {
      const r = await createActivationCode(tenantId);
      if (r.ok) setIssued({ code: r.code, expiresAt: r.expiresAt });
      else toast.error('Không cấp được mã', r.error);
    });

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? 'Đã xong');
      else toast.error('Lỗi', r.error);
      setConfirmRevoke(null);
    });

  return (
    <Card
      title={`Máy POS · ${active.length}${maxDevices ? `/${maxDevices}` : ''}`}
      description="Mỗi máy một mã"
      actions={
        <Button size="sm" variant="primary" icon={KeyRound} loading={pending && !confirmRevoke} onClick={issue}>
          Cấp mã kích hoạt
        </Button>
      }
      flush
    >
      {installations.length === 0 ? (
        <EmptyState icon={MonitorSmartphone} title="Chưa có máy nào" description="Bấm “Cấp mã kích hoạt”, rồi nhập mã vào app POS trên máy của shop." />
      ) : (
        <table className="ui-table ui-table--compact">
          <tbody>
            {installations.map((i) => (
              <tr key={i.id} className={i.revokedAt ? 'is-dim' : ''}>
                <td>
                  <div style={{ fontWeight: 500 }}>
                    <span className="mono muted">#{String(i.terminalNo).padStart(2, '0')}</span> {i.machineName ?? 'Máy không tên'}
                  </div>
                  <div className="cell-sub">
                    {i.revokedAt ? `Thu hồi ${fmt(i.revokedAt)}` : `Online ${ago(i.lastSeenAt)}`}
                    {i.appVersion && ` · v${i.appVersion}`}
                  </div>
                </td>
                <td className="cell-actions">
                  {i.revokedAt ? (
                    <Badge>Đã thu hồi</Badge>
                  ) : confirmRevoke === i.id ? (
                    <Button size="sm" variant="danger" loading={pending} onClick={() => run(() => revokeInstallation(tenantId, i.id))}>
                      Xác nhận thu hồi
                    </Button>
                  ) : (
                    <IconButton size="sm" variant="danger-ghost" icon={XCircle} label="Thu hồi máy" onClick={() => setConfirmRevoke(i.id)} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {codes.length > 0 && (
        <div style={{ padding: '12px 20px 16px', borderTop: '1px solid var(--border)' }}>
          <span className="ui-field__label">Mã đã cấp gần đây</span>
          <TableWrap className="mt-sm">
            <table className="ui-table ui-table--compact">
              <tbody>
                {codes.slice(0, 5).map((c) => {
                  const s = codeStatus(c);
                  return (
                    <tr key={c.id}>
                      <td className="mono">…{c.hint}</td>
                      <td className="muted nowrap">{fmt(c.createdAt)}</td>
                      <td>
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </td>
                      <td className="cell-actions">
                        {s.label === 'Chờ dùng' && (
                          <IconButton size="sm" icon={XCircle} label="Huỷ mã" onClick={() => run(() => revokeActivationCode(tenantId, c.id))} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </div>
      )}

      {issued && <IssuedCodeModal {...issued} onClose={() => setIssued(null)} />}
    </Card>
  );
}

function IssuedCodeModal({ code, expiresAt, onClose }: { code: string; expiresAt: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
  };
  return (
    <Modal
      title="Mã kích hoạt"
      subtitle={`Dùng một lần · hết hạn ${dateTime.format(new Date(expiresAt))}`}
      size="sm"
      dismissable={false}
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Đã ghi lại mã</Button>
        </>
      }
    >
      <Stack gap={14}>
        <div className="activation-code">{code}</div>
        <Button variant="primary" block icon={copied ? Check : Copy} onClick={() => void copy()}>
          {copied ? 'Đã sao chép' : 'Sao chép mã'}
        </Button>
        <Alert tone="warning">Mã chỉ hiện một lần. Gửi cho chủ shop qua Zalo, hoặc nhập trực tiếp trên máy POS ở màn “Kích hoạt”.</Alert>
      </Stack>
    </Modal>
  );
}
