import { useEffect, useState } from 'react';
import type { TimeRate } from '@pos/shared-types';
import { Check, Pencil, Plus, Printer, QrCode, Trash2, Wand2, X } from 'lucide-react';
import type { TableView } from '@shared/ipc';
import { Button, Field, FormGrid, IconButton, Input, Modal, NumberInput, Row, Select, Stack, TableWrap, useFieldErrors, useToast } from '@pos/ui';
import { useFeature, useShopWords } from '../../hooks/useLicense';
import { TableQrModal } from '../qr/TableQrModal';

interface Props {
  tables: TableView[];
  onChanged: () => void;
  onClose: () => void;
}

/** Thêm / sửa / xoá bàn, tạo nhanh "Bàn 1 … Bàn N". */
export function TableManageModal({ tables, onChanged, onClose }: Props) {
  const toast = useToast();
  const { seat, Seat } = useShopWords();
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [quick, setQuick] = useState({ prefix: Seat, from: 1, to: 10, area: '' });
  const [edit, setEdit] = useState<{ id: string; name: string; area: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const qrOrder = useFeature('qrOrder');
  const timeBilling = useFeature('timeBilling');
  const [rates, setRates] = useState<TimeRate[]>([]);
  const [rateId, setRateId] = useState('');
  useEffect(() => {
    if (timeBilling) void window.pos.tables.rates().then(setRates);
  }, [timeBilling]);
  const showRates = timeBilling && rates.length > 0;

  const setTableRate = (t: TableView, id: string) =>
    void run(() => window.pos.tables.save(t.id, { name: t.name, area: t.area, timeRateId: id || null }), id ? `${t.name}: tính giờ` : `${t.name}: thôi tính giờ`);
  const [qrFor, setQrFor] = useState<TableView | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const fe = useFieldErrors<'name' | 'area' | 'quickArea' | 'quickTo' | 'editName' | 'editArea'>();

  const printAll = async () => {
    setPrintingAll(true);
    try {
      const n = await window.pos.qr.printTables(tables.map((t) => t.id));
      toast.success(`Đã in ${n} mã QR`);
    } catch (e) {
      toast.error('Không in được mã QR', (e as Error).message);
    } finally {
      setPrintingAll(false);
    }
  };

  /** `fields`: ô tên bàn / khu vực — lỗi kiểm tra từ máy hiện dưới ô đó thay vì toast. */
  const run = async (fn: () => Promise<unknown>, ok?: string, fields?: { name: 'name' | 'editName'; area: 'area' | 'editArea' }) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      onChanged();
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      if (fields && /^Nhập tên bàn|^Tên bàn|^Đã có bàn/.test(msg)) fe.setErrors({ [fields.name]: msg });
      else if (fields && /^Tên khu vực/.test(msg)) fe.setErrors({ [fields.area]: msg });
      else toast.error('Không lưu được', msg);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addOne = async () => {
    if (!fe.check({ name: !name.trim() && `Nhập tên ${seat}` })) return;
    if (await run(() => window.pos.tables.save(null, { name, area: area || null, timeRateId: rateId || null }), `Đã thêm ${name.trim()}`, { name: 'name', area: 'area' })) setName('');
  };

  const saveEdit = async (id: string) => {
    if (!edit) return;
    if (!fe.check({ editName: !edit.name.trim() && `Nhập tên ${seat}` })) return;
    if (await run(() => window.pos.tables.save(id, { name: edit.name, area: edit.area || null }), undefined, { name: 'editName', area: 'editArea' })) setEdit(null);
  };

  const addMany = async () => {
    const { prefix, from, to } = quick;
    const ok = fe.check({
      quickTo: to < from ? 'Số cuối phải lớn hơn hoặc bằng số đầu' : to - from >= 200 && `Tạo tối đa 200 ${seat} một lần`,
    });
    if (!ok) return;
    const names = Array.from({ length: to - from + 1 }, (_, i) => `${prefix.trim()} ${from + i}`.trim());
    setBusy(true);
    try {
      const n = await window.pos.tables.createMany(names, quick.area.trim() || null);
      toast.success(n ? `Đã tạo ${n} ${seat}` : `Các ${seat} này đã có`);
      onChanged();
    } catch (e) {
      const msg = (e as Error).message;
      if (/200 bàn/.test(msg)) fe.setErrors({ quickTo: msg });
      else if (/^Tên khu vực/.test(msg)) fe.setErrors({ quickArea: msg });
      else toast.error('Không tạo được', msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Quản lý ${seat}`} subtitle="Đồng bộ sang các máy POS khác của cửa hàng" size="lg" onClose={onClose}>
      <Stack gap={20}>
        <div className="manage-forms">
          <form noValidate
            className="manage-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addOne();
            }}
          >
            <b>Thêm một {seat}</b>
            <FormGrid>
              <Field label={`Tên ${seat}`} required error={fe.errors.name}>
                <Input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    fe.clear('name');
                  }}
                  maxLength={40}
                  placeholder={`Vd: ${Seat} 5, VIP 1`}
                />
              </Field>
              <Field label="Khu vực (không bắt buộc)" error={fe.errors.area}>
                <Input
                  value={area}
                  onChange={(e) => {
                    setArea(e.target.value);
                    fe.clear('area');
                  }}
                  maxLength={40}
                  placeholder="Vd: Tầng 1"
                />
              </Field>
              {showRates && (
                <Field label="Tính giờ" full>
                  <Select value={rateId} onChange={(e) => setRateId(e.target.value)}>
                    <option value="">Không tính giờ</option>
                    {rates.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.isActive ? '' : ' (tạm ngừng)'}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </FormGrid>
            <Button type="submit" icon={Plus} loading={busy}>
              Thêm {seat}
            </Button>
          </form>
          <div className="manage-form">
            <b>Tạo nhanh nhiều {seat}</b>
            <FormGrid>
              <Field label="Tên đầu">
                <Input value={quick.prefix} maxLength={30} onChange={(e) => setQuick({ ...quick, prefix: e.target.value })} />
              </Field>
              <Field label="Khu vực" error={fe.errors.quickArea}>
                <Input
                  value={quick.area}
                  maxLength={40}
                  onChange={(e) => {
                    setQuick({ ...quick, area: e.target.value });
                    fe.clear('quickArea');
                  }}
                  placeholder="Không bắt buộc"
                />
              </Field>
              <Field label="Từ số">
                <NumberInput
                  min={0}
                  value={quick.from}
                  onChange={(from) => {
                    setQuick({ ...quick, from });
                    fe.clear('quickTo');
                  }}
                />
              </Field>
              <Field label="Đến số" error={fe.errors.quickTo}>
                <NumberInput
                  min={0}
                  value={quick.to}
                  onChange={(to) => {
                    setQuick({ ...quick, to });
                    fe.clear('quickTo');
                  }}
                />
              </Field>
            </FormGrid>
            <Button icon={Wand2} loading={busy} onClick={() => void addMany()}>
              Tạo {quick.prefix.trim()} {quick.from} → {quick.to}
            </Button>
          </div>
        </div>

        {qrOrder && tables.length > 0 && (
          <Row gap={8}>
            <Button icon={Printer} loading={printingAll} onClick={() => void printAll()}>
              In mã QR tất cả {seat} ({tables.length})
            </Button>
            <span className="muted" style={{ fontSize: 13 }}>
              In ra máy in hoá đơn, cắt theo đường gạch rồi dán lên {seat} — khách quét để tự gọi món.
            </span>
          </Row>
        )}

        {tables.length > 0 && (
          <TableWrap maxHeight={320}>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Tên {seat}</th>
                  <th>Khu vực</th>
                  {showRates && <th style={{ width: 170 }}>Tính giờ</th>}
                  <th style={{ width: 120 }}>Trạng thái</th>
                  <th style={{ width: qrOrder ? 132 : 96 }} />
                </tr>
              </thead>
              <tbody>
                {tables.map((t) =>
                  edit?.id === t.id ? (
                    <tr key={t.id}>
                      <td>
                        <Field error={fe.errors.editName}>
                          <Input
                            size="sm"
                            autoFocus
                            value={edit.name}
                            maxLength={40}
                            onChange={(e) => {
                              setEdit({ ...edit, name: e.target.value });
                              fe.clear('editName');
                            }}
                          />
                        </Field>
                      </td>
                      <td>
                        <Field error={fe.errors.editArea}>
                          <Input
                            size="sm"
                            value={edit.area}
                            maxLength={40}
                            onChange={(e) => {
                              setEdit({ ...edit, area: e.target.value });
                              fe.clear('editArea');
                            }}
                          />
                        </Field>
                      </td>
                      {showRates && <td />}
                      <td />
                      <td>
                        <Row gap={4}>
                          <IconButton
                            size="sm"
                            variant="secondary"
                            icon={Check}
                            label="Lưu"
                            onClick={() => void saveEdit(t.id)}
                          />
                          <IconButton
                            size="sm"
                            variant="ghost"
                            icon={X}
                            label="Huỷ"
                            onClick={() => {
                              setEdit(null);
                              fe.clear('editName', 'editArea');
                            }}
                          />
                        </Row>
                      </td>
                    </tr>
                  ) : (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 500 }}>{t.name}</td>
                      <td className="muted">{t.area ?? '—'}</td>
                      {showRates && (
                        <td>
                          <Select value={t.timeRateId ?? ''} disabled={busy} onChange={(e) => setTableRate(t, e.target.value)} aria-label={`Tính giờ ${t.name}`}>
                            <option value="">Không tính giờ</option>
                            {rates.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                                {r.isActive ? '' : ' (tạm ngừng)'}
                              </option>
                            ))}
                          </Select>
                        </td>
                      )}
                      <td className="muted">{t.order ? 'Đang có khách' : 'Trống'}</td>
                      <td>
                        <Row gap={4}>
                          {qrOrder && <IconButton size="sm" variant="ghost" icon={QrCode} label="Mã QR gọi món" onClick={() => setQrFor(t)} />}
                          <IconButton
                            size="sm"
                            variant="ghost"
                            icon={Pencil}
                            label="Sửa"
                            onClick={() => {
                              setEdit({ id: t.id, name: t.name, area: t.area ?? '' });
                              fe.clear('editName', 'editArea');
                            }}
                          />
                          <IconButton
                            size="sm"
                            variant="danger-ghost"
                            icon={Trash2}
                            label="Xoá"
                            disabled={!!t.order || busy}
                            onClick={() => void run(() => window.pos.tables.remove(t.id), `Đã xoá ${t.name}`)}
                          />
                        </Row>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Stack>
      {qrFor && <TableQrModal tableId={qrFor.id} tableName={qrFor.name} onClose={() => setQrFor(null)} />}
    </Modal>
  );
}
