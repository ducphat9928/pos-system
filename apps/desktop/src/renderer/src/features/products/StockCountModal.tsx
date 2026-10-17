import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import type { ID, Product, ProductSerial, StockAdjustReason } from '@pos/shared-types';
import type { BatchStock } from '@shared/ipc';
import { ADJUST_REASON_LABEL } from '../../lib/format';
import { Alert, Badge, Button, Checkbox, EmptyState, Field, FormGrid, formatVnd, Input, Modal, NumberInput, Select, Stack, TableWrap, useToast } from '@pos/ui';
import { expiryBadge, formatExpiry } from './StockModal';

interface Props {
  product: Product;
  onClose: () => void;
  /** Gọi sau khi điều chỉnh thành công để danh sách tải lại tồn kho. */
  onChanged: () => void;
}

/** Dòng kiểm của sản phẩm theo lô; batchId null = hàng không gắn lô (tồn từ trước khi bật quản lý lô). */
interface BatchLine {
  batchId: ID | null;
  label: string;
  expiryDate: string | null;
  system: number;
  cost: number;
}

/** Số có dấu + / − (chênh lệch). */
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function Diff({ diff, unit }: { diff: number; unit: string }) {
  if (diff === 0) return <Badge tone="neutral">Khớp</Badge>;
  return <Badge tone={diff > 0 ? 'primary' : 'danger'}>{`${signed(diff)} ${unit} · ${diff > 0 ? 'dư' : 'thiếu'}`}</Badge>;
}

/**
 * Kiểm kho một sản phẩm: nhập SỐ ĐẾM THỰC TẾ, máy tính chênh lệch và ghi phiếu điều chỉnh có lý do
 * (repos/stock-count.ts). Theo lô: đếm từng lô; theo serial: đánh dấu serial không thấy / tìm lại được.
 */
export function StockCountModal({ product, onClose, onChanged }: Props) {
  const toast = useToast();
  const isSerial = product.trackingMode === 'serial';
  const isBatch = !isSerial && product.trackBatches;
  const [reason, setReason] = useState<StockAdjustReason>('count');
  const [note, setNote] = useState('');
  const [counted, setCounted] = useState(product.stockQty < 0 ? 0 : product.stockQty);
  const [lines, setLines] = useState<BatchLine[]>([]);
  const [batchCounts, setBatchCounts] = useState<Record<string, number>>({});
  const [serials, setSerials] = useState<ProductSerial[]>([]);
  const [picked, setPicked] = useState<Set<ID>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isSerial) {
      void window.pos.stock.listSerials(product.id).then((all) => setSerials(all.filter((s) => s.status === 'in_stock' || s.status === 'lost')));
    } else if (isBatch) {
      void window.pos.stock.listBatches(product.id).then((batches: BatchStock[]) => {
        const inBatches = batches.reduce((s, b) => s + b.remaining, 0);
        const rows: BatchLine[] = batches.map((b) => ({
          batchId: b.id,
          label: b.batchNo ?? '—',
          expiryDate: b.expiryDate,
          system: b.remaining,
          cost: b.costPrice,
        }));
        const loose = product.stockQty - inBatches;
        if (loose !== 0) rows.push({ batchId: null, label: 'Không gắn lô', expiryDate: null, system: loose, cost: product.costPrice });
        setLines(rows);
        setBatchCounts(Object.fromEntries(rows.map((r) => [r.batchId ?? '', Math.max(0, r.system)])));
      });
    }
  }, [product.id, product.stockQty, product.costPrice, isSerial, isBatch]);

  // Chênh lệch dự kiến (số lượng + giá trị theo giá vốn) — máy chủ tính lại khi ghi
  const preview = useMemo(() => {
    if (isSerial) {
      return serials
        .filter((s) => picked.has(s.id))
        .reduce((a, s) => {
          const d = s.status === 'in_stock' ? -1 : 1;
          return { qty: a.qty + d, value: a.value + d * s.costPrice, lines: a.lines + 1 };
        }, { qty: 0, value: 0, lines: 0 });
    }
    if (isBatch) {
      return lines.reduce(
        (a, l) => {
          const d = (batchCounts[l.batchId ?? ''] ?? l.system) - l.system;
          return d === 0 ? a : { qty: a.qty + d, value: a.value + d * l.cost, lines: a.lines + 1 };
        },
        { qty: 0, value: 0, lines: 0 },
      );
    }
    const d = counted - product.stockQty;
    return { qty: d, value: d * product.costPrice, lines: d === 0 ? 0 : 1 };
  }, [isSerial, isBatch, serials, picked, lines, batchCounts, counted, product.stockQty, product.costPrice]);

  const toggle = (id: ID, on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = async () => {
    setError(null);
    if (preview.lines === 0) {
      setError('Số đếm khớp tồn kho — không có gì để điều chỉnh');
      return;
    }
    setSaving(true);
    try {
      const res = await window.pos.stock.count({
        productId: product.id,
        reason,
        note,
        counted: !isSerial && !isBatch ? counted : undefined,
        batches: isBatch
          ? lines.filter((l) => (batchCounts[l.batchId ?? ''] ?? l.system) !== l.system).map((l) => ({ batchId: l.batchId, counted: batchCounts[l.batchId ?? '']! }))
          : undefined,
        missingSerialIds: isSerial ? serials.filter((s) => picked.has(s.id) && s.status === 'in_stock').map((s) => s.id) : undefined,
        foundSerialIds: isSerial ? serials.filter((s) => picked.has(s.id) && s.status === 'lost').map((s) => s.id) : undefined,
      });
      toast.success(
        `Đã điều chỉnh ${signed(res.qtyChange)} ${product.unit}`,
        `${product.name} · tồn kho ${res.product.stockQty} · ${res.valueChange >= 0 ? '+' : '−'}${formatVnd(Math.abs(res.valueChange))} ₫ theo giá vốn`,
      );
      onChanged();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const inStock = serials.filter((s) => s.status === 'in_stock');
  const lost = serials.filter((s) => s.status === 'lost');

  return (
    <Modal
      title={`Kiểm kho · ${product.name}`}
      subtitle={
        <>
          Tồn trên máy: <b>{product.stockQty}</b> {product.unit} — nhập số đếm thực tế, máy tự ghi phiếu điều chỉnh phần chênh lệch
        </>
      }
      size="lg"
      dismissable={false}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          {preview.lines > 0 && (
            <span className="muted">
              Chênh lệch <b>{signed(preview.qty)}</b> {product.unit} · {preview.value >= 0 ? '+' : '−'}
              {formatVnd(Math.abs(preview.value))} ₫ theo giá vốn
            </span>
          )}
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" variant="primary" icon={ClipboardCheck} loading={saving} disabled={preview.lines === 0}>
            Ghi phiếu điều chỉnh
          </Button>
        </>
      }
    >
      <Stack gap={20}>
        <FormGrid>
          {!isSerial && !isBatch && (
            <Field label="Số đếm thực tế" required hint={<Diff diff={counted - product.stockQty} unit={product.unit} />}>
              <NumberInput autoFocus min={0} value={counted} onChange={setCounted} right={product.unit} />
            </Field>
          )}
          <Field label="Lý do" required>
            <Select value={reason} onChange={(e) => setReason(e.target.value as StockAdjustReason)}>
              {(Object.keys(ADJUST_REASON_LABEL) as StockAdjustReason[]).map((r) => (
                <option key={r} value={r}>
                  {ADJUST_REASON_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Ghi chú" hint="Ai đếm, biên bản số…" full={isSerial || isBatch}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </FormGrid>

        {isBatch && (
          <TableWrap maxHeight={320}>
            {lines.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title="Không có lô nào còn hàng" description="Nhập kho kèm hạn dùng để có lô." />
            ) : (
              <table className="ui-table ui-table--compact">
                <thead>
                  <tr>
                    <th>Hạn dùng</th>
                    <th>Số lô</th>
                    <th className="num">Trên máy</th>
                    <th className="num">Đếm thực tế</th>
                    <th>Chênh lệch</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const key = l.batchId ?? '';
                    const value = batchCounts[key] ?? l.system;
                    const badge = l.expiryDate ? expiryBadge(l.expiryDate, product.expiryWarnDays ?? undefined) : null;
                    return (
                      <tr key={key}>
                        <td className="nowrap">
                          {l.expiryDate ? formatExpiry(l.expiryDate) : '—'} {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
                        </td>
                        <td className="mono">{l.label}</td>
                        <td className="num">{l.system}</td>
                        <td className="num" style={{ width: 130 }}>
                          <NumberInput min={0} value={value} onChange={(v) => setBatchCounts((c) => ({ ...c, [key]: v }))} />
                        </td>
                        <td>
                          <Diff diff={value - l.system} unit={product.unit} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </TableWrap>
        )}

        {isSerial && (
          <TableWrap maxHeight={320}>
            {serials.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title="Không có serial nào trong kho" />
            ) : (
              <table className="ui-table ui-table--compact">
                <thead>
                  <tr>
                    <th>Serial</th>
                    <th>Trạng thái</th>
                    <th>Kết quả kiểm</th>
                  </tr>
                </thead>
                <tbody>
                  {[...inStock, ...lost].map((s) => (
                    <tr key={s.id}>
                      <td className="mono">{s.serial}</td>
                      <td>
                        <Badge tone={s.status === 'lost' ? 'danger' : 'success'}>{s.status === 'lost' ? 'Thất lạc' : 'Trong kho'}</Badge>
                      </td>
                      <td>
                        <Checkbox
                          checked={picked.has(s.id)}
                          onChange={(on) => toggle(s.id, on)}
                          label={s.status === 'in_stock' ? 'Không thấy — chuyển Thất lạc' : 'Đã tìm thấy — về kho'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </TableWrap>
        )}

        {error && <Alert>{error}</Alert>}
      </Stack>
    </Modal>
  );
}
