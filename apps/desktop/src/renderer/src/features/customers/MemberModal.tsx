import { useCallback, useEffect, useState } from 'react';
import { Award, Copy, Download, Printer, Save, Ticket } from 'lucide-react';
import type { CustomerInput, MemberSummary, PointEntry } from '@shared/ipc';
import { POINT_TYPE_LABEL } from '@shared/loyalty';
import {
  Alert,
  Button,
  EmptyState,
  Field,
  FormGrid,
  Input,
  Modal,
  NumberInput,
  PhoneInput,
  Row,
  Select,
  Stat,
  TableWrap,
  Tabs,
  Textarea,
  formatVnd,
  useFieldErrors,
  useToast,
} from '@pos/ui';
import { useIsOwner } from '../../hooks/useLicense';
import { useShopSettings } from '../../hooks/useShopSettings';
import { formatDateTime } from '../../lib/format';
import { MemberCard, memberCardPng } from './MemberCard';
import { IssueVoucherModal } from '../vouchers/VoucherModals';

interface Props {
  customerId: string;
  onClose: () => void;
  onChanged: () => void;
}

type Tab = 'points' | 'info';

/** Chi tiết khách thân thiết: thẻ điện tử (in / lưu ảnh / sao chép gửi Zalo), điểm, lịch sử điểm, sửa thông tin. */
export function MemberModal({ customerId, onClose, onChanged }: Props) {
  const toast = useToast();
  const isOwner = useIsOwner();
  const { settings } = useShopSettings();
  const loyalty = settings?.loyalty;
  const [member, setMember] = useState<MemberSummary | null>(null);
  const [history, setHistory] = useState<PointEntry[]>([]);
  const [tab, setTab] = useState<Tab>('points');
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [gifting, setGifting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, h] = await Promise.all([window.pos.customers.member(customerId), window.pos.customers.pointHistory(customerId)]);
      setMember(m);
      setHistory(h);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [customerId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!member) {
    return (
      <Modal title="Khách hàng" onClose={onClose}>
        {error ? <Alert>{error}</Alert> : <p className="muted">Đang tải…</p>}
      </Modal>
    );
  }

  const showLoyalty = !!loyalty?.enabled;
  const tierIndex = member.tier && loyalty ? loyalty.tiers.findIndex((t) => t.name === member.tier!.name) : -1;
  const card = { member, shopName: settings?.shopName ?? '', tierIndex, showLoyalty };
  const fileName = `the-thanh-vien-${member.customer.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;

  const savePng = async () => {
    const blob = await memberCardPng(card);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const copyPng = async () => {
    try {
      const blob = await memberCardPng(card);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast.success('Đã sao chép ảnh thẻ', 'Dán (Ctrl+V) vào Zalo / Messenger để gửi cho khách');
    } catch (e) {
      toast.error('Không sao chép được ảnh', (e as Error).message);
    }
  };

  const print = async () => {
    setPrinting(true);
    try {
      await window.pos.printer.printMemberCard(customerId);
    } catch (e) {
      toast.error('Không in được thẻ', (e as Error).message);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Modal title={member.customer.name} subtitle={member.customer.phone ?? 'Chưa có SĐT'} size="lg" onClose={onClose}>
      <div className="member-modal">
        <div className="member-modal__card">
          <MemberCard {...card} />
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            <Button size="sm" icon={Printer} loading={printing} onClick={() => void print()}>
              In thẻ
            </Button>
            <Button size="sm" icon={Download} onClick={() => void savePng()}>
              Lưu ảnh
            </Button>
            <Button size="sm" icon={Copy} onClick={() => void copyPng()}>
              Sao chép ảnh
            </Button>
            {isOwner && (
              <Button size="sm" icon={Ticket} onClick={() => setGifting(true)}>
                Tặng voucher
              </Button>
            )}
          </Row>
          <p className="muted member-modal__hint">Gửi ảnh thẻ cho khách qua Zalo. Khi thanh toán, quét QR trên thẻ ở ô tìm sản phẩm (F2) để chọn khách.</p>
        </div>

        <div className="member-modal__main">
          <div className="member-modal__stats">
            {showLoyalty && <Stat label="Điểm hiện có" value={formatVnd(member.points)} hint={loyalty && `≈ ${formatVnd(member.points * loyalty.pointValue)} ₫`} />}
            <Stat label="Tổng chi tiêu" value={`${formatVnd(member.totalSpent)} ₫`} hint={`${member.orderCount} đơn`} />
            {showLoyalty && (
              <Stat
                label="Hạng"
                value={member.tier?.name ?? '—'}
                hint={member.nextTier ? `Còn ${formatVnd(member.nextTier.remaining)} ₫ lên ${member.nextTier.name}` : 'Hạng cao nhất'}
              />
            )}
          </div>

          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'points', label: 'Lịch sử điểm', count: history.length },
              { id: 'info', label: 'Thông tin' },
            ]}
          />

          {tab === 'points' ? (
            <>
              {isOwner && (
                <AdjustPoints
                  customerId={customerId}
                  onDone={(m) => {
                    setMember(m);
                    void load();
                    onChanged();
                  }}
                />
              )}
              {history.length === 0 ? (
                <EmptyState icon={Award} title="Chưa có lần tích / đổi điểm nào" description={showLoyalty ? 'Chọn khách này khi thanh toán để tích điểm.' : 'Bật tích điểm ở trang Khách hàng.'} />
              ) : (
                <TableWrap maxHeight={300}>
                  <table className="ui-table ui-table--compact">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Loại</th>
                        <th>Đơn / ghi chú</th>
                        <th className="num">Điểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={h.id}>
                          <td className="nowrap">{formatDateTime(h.createdAt)}</td>
                          <td>{POINT_TYPE_LABEL[h.type]}</td>
                          <td>
                            {h.orderCode && <span className="mono">{h.orderCode}</span>}
                            {h.type === 'redeem' && h.amount > 0 && <span className="muted"> · trừ {formatVnd(h.amount)} ₫</span>}
                            {!h.orderCode && h.note && <span className="muted">{h.note}</span>}
                          </td>
                          <td className={`num ${h.points < 0 ? 'text-danger' : 'text-success'}`} style={{ fontWeight: 600 }}>
                            {h.points > 0 ? '+' : ''}
                            {formatVnd(h.points)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </>
          ) : (
            <CustomerInfoForm
              member={member}
              onSaved={(m) => {
                setMember(m);
                onChanged();
              }}
            />
          )}
        </div>
      </div>
      {gifting && (
        <IssueVoucherModal
          customerIds={[customerId]}
          customerLabel={member.customer.name}
          onClose={() => setGifting(false)}
          onIssued={() => undefined}
        />
      )}
    </Modal>
  );
}

/** Chủ shop cộng / trừ điểm tay (tặng sinh nhật, sửa nhầm…). */
function AdjustPoints({ customerId, onDone }: { customerId: string; onDone: (m: MemberSummary) => void }) {
  const toast = useToast();
  const [sign, setSign] = useState<'+' | '-'>('+');
  const [points, setPoints] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const fe = useFieldErrors<'points' | 'note'>();

  const submit = async () => {
    if (!fe.check({ points: points <= 0 && 'Nhập số điểm', note: !note.trim() && 'Ghi lý do' })) return;
    setSaving(true);
    try {
      const m = await window.pos.customers.adjustPoints(customerId, sign === '+' ? points : -points, note);
      toast.success(`Đã ${sign === '+' ? 'cộng' : 'trừ'} ${points} điểm`);
      setPoints(0);
      setNote('');
      onDone(m);
    } catch (e) {
      fe.setErrors({ points: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="member-adjust">
      <div style={{ width: 90 }}>
        <Select value={sign} onChange={(e) => setSign(e.target.value as '+' | '-')} aria-label="Cộng hay trừ">
          <option value="+">Cộng</option>
          <option value="-">Trừ</option>
        </Select>
      </div>
      <div style={{ width: 110 }}>
        <Field error={fe.errors.points}>
          <NumberInput value={points} onChange={(v) => (setPoints(v), fe.clear('points'))} aria-label="Số điểm" />
        </Field>
      </div>
      <div style={{ flex: 1, minWidth: 160 }}>
        <Field error={fe.errors.note}>
          <Input value={note} maxLength={200} placeholder="Lý do (vd: tặng sinh nhật)" onChange={(e) => (setNote(e.target.value), fe.clear('note'))} />
        </Field>
      </div>
      <Button loading={saving} onClick={() => void submit()}>
        Điều chỉnh
      </Button>
    </div>
  );
}

function CustomerInfoForm({ member, onSaved }: { member: MemberSummary; onSaved: (m: MemberSummary) => void }) {
  const toast = useToast();
  const c = member.customer;
  const [form, setForm] = useState<CustomerInput>({ name: c.name, phone: c.phone, email: c.email, address: c.address, note: c.note });
  const [saving, setSaving] = useState(false);
  const fe = useFieldErrors<'name' | 'phone'>();
  const set = <K extends keyof CustomerInput>(k: K, v: CustomerInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    fe.clear(k as 'name');
  };

  const save = async () => {
    if (!fe.check({ name: !form.name.trim() && 'Nhập tên khách' })) return;
    setSaving(true);
    try {
      await window.pos.customers.update(c.id, form);
      onSaved(await window.pos.customers.member(c.id));
      toast.success('Đã lưu thông tin khách');
    } catch (e) {
      const msg = (e as Error).message;
      fe.setErrors(/SĐT|điện thoại/.test(msg) ? { phone: msg } : { name: msg });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="member-info">
      <FormGrid>
        <Field label="Tên khách" required error={fe.errors.name}>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Số điện thoại" error={fe.errors.phone}>
          <PhoneInput value={form.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="Email">
          <Input value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field label="Địa chỉ">
          <Input value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <Field label="Ghi chú" full hint="Sinh nhật, sở thích, món hay gọi…">
          <Textarea rows={2} value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} />
        </Field>
      </FormGrid>
      <Row style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <Button variant="primary" icon={Save} loading={saving} onClick={() => void save()}>
          Lưu thông tin
        </Button>
      </Row>
    </div>
  );
}
