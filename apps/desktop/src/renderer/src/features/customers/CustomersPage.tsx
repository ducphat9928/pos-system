import { useCallback, useEffect, useRef, useState } from 'react';
import { Award, Search, Settings2, UserPlus, Users } from 'lucide-react';
import type { MemberQuery, MemberSummary } from '@shared/ipc';
import { formatMemberCode } from '@shared/loyalty';
import { Alert, Badge, Button, EmptyState, Field, Input, Kbd, Modal, PageHeader, Pager, PhoneInput, Row, Select, Stack, TableWrap, formatVnd, useDebouncedValue, useHotkeys, usePagination } from '@pos/ui';
import { useIsOwner } from '../../hooks/useLicense';
import { useShopSettings } from '../../hooks/useShopSettings';
import { formatDateTime } from '../../lib/format';
import { LoyaltySettingsModal } from './LoyaltySettingsModal';
import { MemberModal } from './MemberModal';
import './customers.css';

const SORTS: { id: NonNullable<MemberQuery['sort']>; label: string }[] = [
  { id: 'recent', label: 'Mua gần đây' },
  { id: 'spent', label: 'Chi tiêu nhiều' },
  { id: 'points', label: 'Nhiều điểm' },
  { id: 'name', label: 'Tên A → Z' },
];

/** Khách hàng thân thiết: danh sách, điểm, hạng thẻ, thẻ thành viên điện tử, cài đặt tích điểm. */
export function CustomersPage({ active }: { active: boolean }) {
  const isOwner = useIsOwner();
  const { settings } = useShopSettings();
  const loyalty = settings?.loyalty;
  const [list, setList] = useState<MemberSummary[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<NonNullable<MemberQuery['sort']>>('recent');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const q = useDebouncedValue(search.trim());
  const { pageItems, pagerProps } = usePagination(list, `${q}|${sort}`);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setList(await window.pos.customers.list({ search: q, sort }));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [q, sort]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  useHotkeys({ F2: () => searchRef.current?.focus(), F3: () => setCreating(true) }, { enabled: active });

  const showLoyalty = !!loyalty?.enabled;

  return (
    <div className="page customers">
      <PageHeader
        title="Khách hàng"
        subtitle={showLoyalty ? `Tích điểm: mỗi ${formatVnd(loyalty!.earnAmount)} ₫ = 1 điểm · 1 điểm = ${formatVnd(loyalty!.pointValue)} ₫` : 'Khách đã mua, thẻ thành viên điện tử'}
        actions={
          <Row gap={8}>
            {isOwner && (
              <Button icon={Settings2} onClick={() => setSettingsOpen(true)}>
                Cài đặt tích điểm
              </Button>
            )}
            <Button variant="primary" icon={UserPlus} shortcut="F3" onClick={() => setCreating(true)}>
              Thêm khách
            </Button>
          </Row>
        }
      />

      {!showLoyalty && isOwner && (
        <Alert tone="info" className="mb">
          <span className="row" style={{ gap: 12 }}>
            <span style={{ flex: 1 }}>
              <b>Tích điểm đang tắt.</b> Bật để khách được cộng điểm mỗi lần mua, dùng điểm trừ tiền và lên hạng thẻ (Bạc, Vàng…) có ưu đãi.
            </span>
            <Button size="sm" icon={Award} onClick={() => setSettingsOpen(true)}>
              Bật tích điểm
            </Button>
          </span>
        </Alert>
      )}
      {error && <Alert className="mb">{error}</Alert>}

      <Row className="mb">
        <div style={{ flex: 1 }}>
          <Input
            ref={searchRef}
            icon={Search}
            right={<Kbd>F2</Kbd>}
            placeholder="Tìm theo tên, SĐT hoặc mã thẻ (quét QR thẻ)…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ width: 200 }}>
          <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sắp xếp">
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>
      </Row>

      <TableWrap>
        {list.length === 0 && loaded ? (
          <EmptyState
            icon={Users}
            title={q ? 'Không tìm thấy khách' : 'Chưa có khách hàng'}
            description={q ? 'Thử tên, số điện thoại hoặc mã thẻ khác.' : 'Khách được thêm khi nhập SĐT ở màn thanh toán, hoặc bấm "Thêm khách".'}
          />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Khách hàng</th>
                {showLoyalty && <th>Hạng</th>}
                {showLoyalty && <th className="num">Điểm</th>}
                <th className="num">Tổng chi tiêu</th>
                <th className="num">Số đơn</th>
                <th>Mua gần nhất</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((m) => (
                <tr key={m.customer.id} className="is-clickable" onClick={() => setOpenId(m.customer.id)} title="Bấm để xem thẻ, điểm">
                  <td>
                    <div style={{ fontWeight: 500 }}>{m.customer.name}</div>
                    <div className="cell-sub mono">
                      {m.customer.phone ?? '—'} · {formatMemberCode(m.memberCode)}
                    </div>
                  </td>
                  {showLoyalty && <td>{m.tier ? <Badge tone={m.tier.discountPercent ? 'primary' : 'neutral'}>{m.tier.name}</Badge> : '—'}</td>}
                  {showLoyalty && (
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatVnd(m.points)}
                    </td>
                  )}
                  <td className="num">{formatVnd(m.totalSpent)}</td>
                  <td className="num">{m.orderCount}</td>
                  <td className="muted nowrap">{m.lastVisitAt ? formatDateTime(m.lastVisitAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pager {...pagerProps} />

      {openId && <MemberModal customerId={openId} onClose={() => setOpenId(null)} onChanged={() => void load()} />}
      {creating && (
        <NewCustomerModal
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            void load();
            setOpenId(id);
          }}
        />
      )}
      {settingsOpen && (
        <LoyaltySettingsModal
          onClose={() => {
            setSettingsOpen(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function NewCustomerModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim()) return setError('Nhập tên khách');
    setSaving(true);
    try {
      const c = await window.pos.customers.create({ name, phone: phone || null });
      onCreated(c.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Thêm khách hàng"
      size="sm"
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>Huỷ</Button>
          <span className="spacer" />
          <Button variant="primary" icon={UserPlus} loading={saving} type="submit">
            Thêm
          </Button>
        </>
      }
    >
      <Stack gap={12}>
        <Field label="Tên khách" required>
          <Input autoFocus value={name} onChange={(e) => (setName(e.target.value), setError(null))} />
        </Field>
        <Field label="Số điện thoại" hint="Để khách tra điểm, tìm nhanh khi thanh toán">
          <PhoneInput value={phone} onChange={(e) => (setPhone(e.target.value), setError(null))} />
        </Field>
        {error && <Alert>{error}</Alert>}
      </Stack>
    </Modal>
  );
}
