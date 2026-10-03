import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, Wand2, X } from 'lucide-react';
import type { TableView } from '@shared/ipc';
import { Button, Field, FormGrid, IconButton, Input, Modal, NumberInput, Row, Stack, TableWrap, useToast } from '@pos/ui';

interface Props {
  tables: TableView[];
  onChanged: () => void;
  onClose: () => void;
}

/** Thêm / sửa / xoá bàn, tạo nhanh "Bàn 1 … Bàn N". */
export function TableManageModal({ tables, onChanged, onClose }: Props) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [quick, setQuick] = useState({ prefix: 'Bàn', from: 1, to: 10, area: '' });
  const [edit, setEdit] = useState<{ id: string; name: string; area: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      onChanged();
      return true;
    } catch (e) {
      toast.error('Không lưu được', (e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addOne = async () => {
    if (await run(() => window.pos.tables.save(null, { name, area: area || null }), `Đã thêm ${name.trim()}`)) setName('');
  };

  const addMany = async () => {
    const { prefix, from, to } = quick;
    if (to < from || to - from >= 200) return toast.error('Khoảng số không hợp lệ', 'Tạo tối đa 200 bàn một lần.');
    const names = Array.from({ length: to - from + 1 }, (_, i) => `${prefix.trim()} ${from + i}`.trim());
    setBusy(true);
    try {
      const n = await window.pos.tables.createMany(names, quick.area.trim() || null);
      toast.success(n ? `Đã tạo ${n} bàn` : 'Các bàn này đã có');
      onChanged();
    } catch (e) {
      toast.error('Không tạo được', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Quản lý bàn" subtitle="Bàn / phòng / ghế — đồng bộ sang các máy POS khác của quán" size="lg" onClose={onClose}>
      <Stack gap={20}>
        <div className="manage-forms">
          <form
            className="manage-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addOne();
            }}
          >
            <b>Thêm một bàn</b>
            <FormGrid>
              <Field label="Tên bàn">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Vd: Bàn 5, VIP 1, Ghế nail 2" />
              </Field>
              <Field label="Khu vực (không bắt buộc)">
                <Input value={area} onChange={(e) => setArea(e.target.value)} maxLength={40} placeholder="Vd: Tầng 1" />
              </Field>
            </FormGrid>
            <Button type="submit" icon={Plus} loading={busy} disabled={!name.trim()}>
              Thêm bàn
            </Button>
          </form>
          <div className="manage-form">
            <b>Tạo nhanh nhiều bàn</b>
            <FormGrid>
              <Field label="Tên đầu">
                <Input value={quick.prefix} maxLength={30} onChange={(e) => setQuick({ ...quick, prefix: e.target.value })} />
              </Field>
              <Field label="Khu vực">
                <Input value={quick.area} maxLength={40} onChange={(e) => setQuick({ ...quick, area: e.target.value })} placeholder="Không bắt buộc" />
              </Field>
              <Field label="Từ số">
                <NumberInput min={0} value={quick.from} onChange={(from) => setQuick({ ...quick, from })} />
              </Field>
              <Field label="Đến số">
                <NumberInput min={0} value={quick.to} onChange={(to) => setQuick({ ...quick, to })} />
              </Field>
            </FormGrid>
            <Button icon={Wand2} loading={busy} onClick={() => void addMany()}>
              Tạo {quick.prefix.trim()} {quick.from} → {quick.to}
            </Button>
          </div>
        </div>

        {tables.length > 0 && (
          <TableWrap maxHeight={320}>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Tên bàn</th>
                  <th>Khu vực</th>
                  <th style={{ width: 120 }}>Trạng thái</th>
                  <th style={{ width: 96 }} />
                </tr>
              </thead>
              <tbody>
                {tables.map((t) =>
                  edit?.id === t.id ? (
                    <tr key={t.id}>
                      <td>
                        <Input size="sm" autoFocus value={edit.name} maxLength={40} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                      </td>
                      <td>
                        <Input size="sm" value={edit.area} maxLength={40} onChange={(e) => setEdit({ ...edit, area: e.target.value })} />
                      </td>
                      <td />
                      <td>
                        <Row gap={4}>
                          <IconButton
                            size="sm"
                            variant="secondary"
                            icon={Check}
                            label="Lưu"
                            onClick={async () => {
                              if (await run(() => window.pos.tables.save(t.id, { name: edit.name, area: edit.area || null }))) setEdit(null);
                            }}
                          />
                          <IconButton size="sm" variant="ghost" icon={X} label="Huỷ" onClick={() => setEdit(null)} />
                        </Row>
                      </td>
                    </tr>
                  ) : (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 500 }}>{t.name}</td>
                      <td className="muted">{t.area ?? '—'}</td>
                      <td className="muted">{t.order ? 'Đang có khách' : 'Trống'}</td>
                      <td>
                        <Row gap={4}>
                          <IconButton size="sm" variant="ghost" icon={Pencil} label="Sửa" onClick={() => setEdit({ id: t.id, name: t.name, area: t.area ?? '' })} />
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
    </Modal>
  );
}
