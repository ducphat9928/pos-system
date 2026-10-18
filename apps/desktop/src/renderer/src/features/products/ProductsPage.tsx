import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardCheck, FolderTree, Package, PackagePlus, Plus, ScanBarcode, Tag } from 'lucide-react';
import { ucFirst, type Category, type Product } from '@pos/shared-types';
import { useDebouncedValue } from '@pos/ui';
import { useHotkeys } from '@pos/ui';
import { formatVnd } from '@pos/ui';
import { useShopType } from '../../hooks/useLicense';
import { Alert, Badge, Button, EmptyState, IconButton, Input, Kbd, PageHeader, Pager, Row, Select, TableWrap, usePagination } from '@pos/ui';
import { CatalogSetupModal } from './CatalogSetupModal';
import { ProductFormModal } from './ProductFormModal';
import { StockCountModal } from './StockCountModal';
import { expiryBadge, formatExpiry, StockModal } from './StockModal';
import { useShopSettings } from '../../hooks/useShopSettings';

/** HSD gần nhất của sản phẩm theo lô: chỉ hiện khi đã / sắp hết hạn. */
function ExpiryChip({ date, warnDays }: { date: string; warnDays: number }) {
  const b = expiryBadge(date, warnDays);
  if (b.tone === 'success') return null;
  return (
    <span title={`Lô gần hết hạn nhất: HSD ${formatExpiry(date)}`}>
      <Badge tone={b.tone}>
        HSD {formatExpiry(date).slice(0, 5)} · {b.label}
      </Badge>
    </span>
  );
}
import { LabelPrintModal } from '../printing/LabelPrintModal';
import { ExpiringBatchesAlert } from './ExpiringBatchesAlert';
import { LowStockAlert } from './LowStockAlert';
import { ProductThumb } from './ProductThumb';

type Editing = { mode: 'create' } | { mode: 'edit'; product: Product } | null;

export function ProductsPage() {
  const shopType = useShopType();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [editing, setEditing] = useState<Editing>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [countFor, setCountFor] = useState<Product | null>(null);
  const [labelFor, setLabelFor] = useState<Product | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const debouncedSearch = useDebouncedValue(search);
  const warnDays = useShopSettings().settings?.expiryWarnDays ?? 30;

  const reload = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([
        window.pos.products.list({
          search: debouncedSearch,
          includeInactive: true,
          categoryId: categoryId === '' ? undefined : categoryId === '__none' ? null : categoryId,
        }),
        window.pos.categories.list(),
      ]);
      setProducts(p);
      setCategories(c);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [debouncedSearch, categoryId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useHotkeys({
    F2: () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    },
    F3: () => setEditing({ mode: 'create' }),
  });

  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name;
  const lowStock = products.filter((p) => p.isActive && !p.isService && p.stockQty <= p.minStockQty).length;
  const filtered = search !== '' || categoryId !== '';

  const { pageItems, pagerProps } = usePagination(products, `${debouncedSearch}|${categoryId}`);

  const openStock = (id: string) => void window.pos.products.get(id).then((p) => p && setStockFor(p));

  const closeAndFocus = () => {
    setEditing(null);
    setStockFor(null);
    setCountFor(null);
    searchRef.current?.focus();
  };

  return (
    <div className="page">
      <PageHeader
        title={shopType.itemLabel === 'sản phẩm' ? 'Sản phẩm & Kho' : shopType.catalogLabel}
        subtitle={
          <>
            {products.length} {shopType.itemLabel}
            {lowStock > 0 && (
              <>
                {' · '}
                <span className="text-warning">{lowStock} sắp hết hàng</span>
              </>
            )}
          </>
        }
        actions={
          <Row gap={8}>
            <Button icon={FolderTree} onClick={() => setSetupOpen(true)}>
              Danh mục & tuỳ chọn
            </Button>
            <Button variant="primary" icon={Plus} shortcut="F3" onClick={() => setEditing({ mode: 'create' })}>
              Thêm {shopType.itemLabel}
            </Button>
          </Row>
        }
      />

      <Row className="mb">
        <div style={{ flex: 1 }}>
          <Input
            ref={searchRef}
            autoFocus
            icon={ScanBarcode}
            right={<Kbd>F2</Kbd>}
            placeholder={shopType.barcode ? 'Tìm theo tên, SKU hoặc quét mã vạch…' : 'Tìm theo tên hoặc SKU…'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ width: 220 }}>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="__none">— Chưa phân loại —</option>
          </Select>
        </div>
      </Row>

      {error && <Alert className="mb">{error}</Alert>}
      <LowStockAlert reloadKey={products} onOpenProduct={openStock} />
      <ExpiringBatchesAlert reloadKey={products} onOpenProduct={openStock} />

      <TableWrap>
        {products.length === 0 && loaded ? (
          filtered ? (
            <EmptyState icon={ScanBarcode} title={`Không tìm thấy ${shopType.itemLabel}`} description="Thử từ khoá khác hoặc bỏ lọc danh mục." />
          ) : (
            <EmptyState
              icon={Package}
              title="Chưa có sản phẩm nào"
              description="Thêm sản phẩm đầu tiên để bắt đầu bán hàng và quản lý kho."
              action={
                <Button variant="primary" icon={Plus} onClick={() => setEditing({ mode: 'create' })}>
                  Thêm sản phẩm
                </Button>
              }
            />
          )
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>{ucFirst(shopType.itemLabel)}</th>
                <th>Danh mục</th>
                <th className="num">Giá bán</th>
                <th className="num">Tồn kho</th>
                {shopType.warranty && <th className="num">Bảo hành</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {pageItems.map((p) => {
                const low = !p.isService && p.stockQty <= p.minStockQty;
                return (
                  <tr
                    key={p.id}
                    className={p.isActive ? 'is-clickable' : 'is-clickable is-dim'}
                    onClick={() => setEditing({ mode: 'edit', product: p })}
                    title="Bấm để sửa"
                  >
                    <td>
                      <div className="product-cell">
                        <ProductThumb image={p.image} size={40} />
                        <div style={{ minWidth: 0 }}>
                          <Row gap={6}>
                            <span style={{ fontWeight: 500 }}>{p.name}</span>
                            {p.trackingMode === 'serial' && <Badge tone="primary">Serial</Badge>}
                            {p.trackBatches && <Badge tone="primary">Theo lô</Badge>}
                            {p.nearestExpiry && <ExpiryChip date={p.nearestExpiry} warnDays={p.expiryWarnDays ?? warnDays} />}
                            {p.isService && <Badge tone="primary">Dịch vụ</Badge>}
                            {!p.isActive && <Badge>Ngừng bán</Badge>}
                          </Row>
                          <div className="cell-sub mono">
                            {p.sku}
                            {p.barcode && ` · ${p.barcode}`}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="muted">{categoryName(p.categoryId) ?? '—'}</td>
                    <td className="num" style={{ fontWeight: 600 }}>
                      {formatVnd(p.salePrice)}
                    </td>
                    <td className="num">
                      {p.isService ? (
                        <span className="muted">—</span>
                      ) : low ? (
                        <Badge tone={p.stockQty <= 0 ? 'danger' : 'warning'}>
                          {p.stockQty} {p.unit}
                        </Badge>
                      ) : (
                        `${p.stockQty} ${p.unit}`
                      )}
                    </td>
                    {shopType.warranty && <td className="num muted">{p.warrantyMonths ? `${p.warrantyMonths} tháng` : '—'}</td>}
                    <td className="cell-actions">
                      {shopType.barcode && (
                        <IconButton
                          size="sm"
                          variant="ghost"
                          icon={Tag}
                          label="In tem mã vạch"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLabelFor(p);
                          }}
                        />
                      )}
                      {!p.isService && (
                        <Button
                          size="sm"
                          icon={PackagePlus}
                          onClick={(e) => {
                            e.stopPropagation();
                            setStockFor(p);
                          }}
                        >
                          Nhập kho
                        </Button>
                      )}
                      {!p.isService && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={ClipboardCheck}
                          title="Kiểm kho: nhập số đếm thực tế để điều chỉnh khi thiếu / dư"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCountFor(p);
                          }}
                        >
                          Kiểm kho
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </TableWrap>
      <Pager {...pagerProps} />

      {editing && (
        <ProductFormModal
          product={editing.mode === 'edit' ? editing.product : null}
          categories={categories}
          onCategoryCreated={(c) => setCategories((prev) => [...prev, c])}
          onClose={closeAndFocus}
          onSaved={() => {
            closeAndFocus();
            void reload();
          }}
        />
      )}

      {stockFor && <StockModal product={stockFor} onChanged={() => void reload()} onClose={closeAndFocus} />}
      {countFor && <StockCountModal product={countFor} onChanged={() => void reload()} onClose={closeAndFocus} />}
      {labelFor && <LabelPrintModal product={labelFor} onClose={() => setLabelFor(null)} />}
      {setupOpen && (
        <CatalogSetupModal
          onChanged={() => void reload()}
          onClose={() => {
            setSetupOpen(false);
            searchRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
