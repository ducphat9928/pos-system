'use client';

import { useEffect, useMemo, useState } from 'react';
import { Boxes, LayoutGrid, List, Search } from 'lucide-react';
import { Badge, EmptyState, Input, Pager, Segmented, Select, TableWrap } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { DEVICE_TYPE, SUPPLY_TYPES, type DeviceModel, type DeviceType } from '@/lib/types';
import { PAGE_SIZES } from '@/lib/page-size';
import { savePageSize } from '../../Pagination';
import { StockDevicesButton } from '../DeviceControls';
import { EditModelButton, ModelThumb, StockSupplyButton } from './ModelControls';

type Group = 'all' | 'device' | 'supply';
type Stock = '' | 'in' | 'low' | 'out';
type Sort = 'type' | 'name' | 'price_asc' | 'price_desc' | 'margin' | 'stock';

/** Vật tư dưới mức này / máy dưới 2 cái là "sắp hết". */
const LOW = { quantity: 10, serial: 2 };

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

const stockState = (m: DeviceModel): 'out' | 'low' | 'in' => (m.inStock <= 0 ? 'out' : m.inStock < LOW[m.tracking] ? 'low' : 'in');

/** Danh mục thiết bị & vật tư: lưới ảnh / bảng, lọc ngay trên trình duyệt (danh mục nhỏ, không cần gọi lại máy chủ). */
export function CatalogView({ models, pageSize }: { models: DeviceModel[]; pageSize: number }) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<Group>('all');
  const [type, setType] = useState<DeviceType | ''>('');
  const [active, setActive] = useState<'' | '1' | '0'>('1');
  const [stock, setStock] = useState<Stock>('');
  const [sort, setSort] = useState<Sort>('type');
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(pageSize);

  const shown = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const list = models.filter((m) => {
      if (group === 'device' && m.tracking !== 'serial') return false;
      if (group === 'supply' && m.tracking !== 'quantity') return false;
      if (type && m.type !== type) return false;
      if (active && m.isActive !== (active === '1')) return false;
      if (stock && stockState(m) !== stock) return false;
      if (words.length) {
        const hay = norm(`${m.brand} ${m.model} ${DEVICE_TYPE[m.type]} ${m.description ?? ''}`);
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const by: Record<Sort, (a: DeviceModel, b: DeviceModel) => number> = {
      // Thiết bị (serial) trước, vật tư (quantity) sau
      type: (a, b) => b.tracking.localeCompare(a.tracking) || a.type.localeCompare(b.type) || `${a.brand}${a.model}`.localeCompare(`${b.brand}${b.model}`),
      name: (a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`, 'vi'),
      price_asc: (a, b) => a.salePrice - b.salePrice,
      price_desc: (a, b) => b.salePrice - a.salePrice,
      margin: (a, b) => b.salePrice - b.costPrice - (a.salePrice - a.costPrice),
      stock: (a, b) => a.inStock - b.inStock,
    };
    return list.sort(by[sort]);
  }, [models, q, group, type, active, stock, sort]);

  const typesInGroup = (Object.keys(DEVICE_TYPE) as DeviceType[]).filter((k) =>
    group === 'all' ? true : group === 'supply' ? SUPPLY_TYPES.includes(k) : !SUPPLY_TYPES.includes(k),
  );
  // Đổi bộ lọc → về trang 1
  useEffect(() => setPage(1), [q, group, type, active, stock, sort]);
  const cur = Math.min(page, Math.max(1, Math.ceil(shown.length / size)));
  const pageItems = shown.slice((cur - 1) * size, cur * size);

  const stockValue = shown.reduce((s, m) => s + m.inStock * m.costPrice, 0);
  const filtered = q || group !== 'all' || type || active !== '1' || stock;

  return (
    <>
      <div className="catalog-filters">
        <div className="catalog-filters__search">
          <Input icon={Search} placeholder="Tìm tên, hãng, mô tả…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value as Group);
            setType('');
          }}
          aria-label="Nhóm"
        >
          <option value="all">Tất cả nhóm · {models.length}</option>
          <option value="device">Thiết bị</option>
          <option value="supply">Vật tư</option>
        </Select>
        <Select value={type} onChange={(e) => setType(e.target.value as DeviceType | '')} aria-label="Loại">
          <option value="">Mọi loại</option>
          {typesInGroup.map((k) => (
            <option key={k} value={k}>
              {DEVICE_TYPE[k]}
            </option>
          ))}
        </Select>
        <Select value={stock} onChange={(e) => setStock(e.target.value as Stock)} aria-label="Tồn kho">
          <option value="">Mọi tồn kho</option>
          <option value="in">Còn hàng</option>
          <option value="low">Sắp hết</option>
          <option value="out">Hết hàng</option>
        </Select>
        <Select value={active} onChange={(e) => setActive(e.target.value as '' | '1' | '0')} aria-label="Trạng thái">
          <option value="1">Đang kinh doanh</option>
          <option value="0">Ngừng bán</option>
          <option value="">Mọi trạng thái</option>
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sắp xếp">
          <option value="type">Xếp theo loại</option>
          <option value="name">Tên A → Z</option>
          <option value="price_asc">Giá bán thấp → cao</option>
          <option value="price_desc">Giá bán cao → thấp</option>
          <option value="margin">Lãi nhiều nhất</option>
          <option value="stock">Tồn ít nhất</option>
        </Select>
        <Segmented
          value={view}
          onChange={setView}
          items={[
            { id: 'grid', label: <LayoutGrid size={16} aria-label="Lưới" /> },
            { id: 'table', label: <List size={16} aria-label="Bảng" /> },
          ]}
        />
      </div>
      <p className="muted catalog-summary">
        {shown.length} mặt hàng{filtered ? ' (đang lọc)' : ''} · giá trị tồn kho theo giá nhập <b>{formatVnd(stockValue)}đ</b>
      </p>

      {shown.length === 0 ? (
        <EmptyState icon={Boxes} title={models.length ? 'Không có mặt hàng khớp bộ lọc' : 'Chưa có mặt hàng'} description="Thêm máy in, két tiền, giấy in nhiệt… bạn đang bán." />
      ) : view === 'grid' ? (
        <div className="catalog-grid">
          {pageItems.map((m) => (
            <article key={m.id} className={`catalog-card${m.isActive ? '' : ' catalog-card--off'}`}>
              <div className="catalog-card__media">
                <ModelThumb model={m} size={132} />
                <span className="catalog-card__type">{DEVICE_TYPE[m.type]}</span>
              </div>
              <div className="catalog-card__body">
                <div className="catalog-card__name" title={`${m.brand} ${m.model}`}>
                  <span className="muted">{m.brand}</span> {m.model}
                </div>
                {m.description && <div className="catalog-card__desc">{m.description}</div>}
                <div className="catalog-card__price">
                  <b>{formatVnd(m.salePrice)}đ</b>
                  <span className="muted"> / {m.unit}</span>
                </div>
                <div className="catalog-card__meta">
                  <span>Nhập {formatVnd(m.costPrice)}đ</span>
                  <span className={m.salePrice >= m.costPrice ? 'text-success' : 'text-danger'}>Lãi {formatVnd(m.salePrice - m.costPrice)}đ</span>
                </div>
                <div className="catalog-card__foot">
                  <StockBadge m={m} />
                  {!m.isActive && <Badge tone="neutral">Ngừng bán</Badge>}
                  <span className="spacer" />
                  {m.tracking === 'quantity' ? <StockSupplyButton model={m} /> : m.isActive && <StockDevicesButton models={models} modelId={m.id} />}
                  <EditModelButton model={m} />
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <TableWrap>
          <table className="ui-table">
            <thead>
              <tr>
                <th>Mặt hàng</th>
                <th>Loại</th>
                <th className="num">Giá nhập</th>
                <th className="num">Giá bán</th>
                <th className="num">Lãi</th>
                <th className="num">Bảo hành</th>
                <th className="num">Tồn kho</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pageItems.map((m) => (
                <tr key={m.id} className={m.isActive ? undefined : 'muted'}>
                  <td>
                    <span className="row" style={{ gap: 10 }}>
                      <ModelThumb model={m} size={40} />
                      <span>
                        <b>
                          {m.brand} {m.model}
                        </b>
                        {!m.isActive && (
                          <>
                            {' '}
                            <Badge tone="neutral">Ngừng bán</Badge>
                          </>
                        )}
                      </span>
                    </span>
                  </td>
                  <td>{DEVICE_TYPE[m.type]}</td>
                  <td className="num">{formatVnd(m.costPrice)}</td>
                  <td className="num" style={{ fontWeight: 600 }}>
                    {formatVnd(m.salePrice)}
                    <span className="muted" style={{ fontWeight: 400 }}>
                      {' '}
                      / {m.unit}
                    </span>
                  </td>
                  <td className="num">{formatVnd(m.salePrice - m.costPrice)}</td>
                  <td className="num">{m.warrantyMonths ? `${m.warrantyMonths} tháng` : '—'}</td>
                  <td className="num">
                    <StockBadge m={m} />
                  </td>
                  <td className="nowrap" style={{ width: 80, textAlign: 'right' }}>
                    {m.tracking === 'quantity' ? <StockSupplyButton model={m} /> : m.isActive && <StockDevicesButton models={models} modelId={m.id} />}
                    <EditModelButton model={m} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Pager
        page={cur}
        size={size}
        total={shown.length}
        sizes={PAGE_SIZES}
        onPage={setPage}
        onSize={(n) => {
          savePageSize(n);
          setSize(n);
          setPage(1);
        }}
      />
    </>
  );
}

function StockBadge({ m }: { m: DeviceModel }) {
  const s = stockState(m);
  const text = `${m.inStock} ${m.tracking === 'serial' ? 'máy' : m.unit}`;
  return <Badge tone={s === 'out' ? 'danger' : s === 'low' ? 'warning' : 'success'}>{s === 'out' ? `Hết · ${text}` : `Tồn ${text}`}</Badge>;
}
