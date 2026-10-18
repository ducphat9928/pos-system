import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, FolderTree, ListPlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { optionGroupError, type OptionGroup, type Product, type ProductOption } from '@pos/shared-types';
import type { CategoryView, OptionGroupInput } from '@shared/ipc';
import { Alert, Badge, Button, Checkbox, EmptyState, Field, FormGrid, IconButton, Input, Modal, MoneyInput, NumberInput, Row, Segmented, Stack, Tabs, formatVnd, useToast } from '@pos/ui';
import { useShopType } from '../../hooks/useLicense';
import './catalog-setup.css';

type Tab = 'categories' | 'options';

interface Props {
  initialTab?: Tab;
  /** Danh mục / nhóm tuỳ chọn đã đổi → trang Sản phẩm tải lại. */
  onChanged: () => void;
  onClose: () => void;
}

/** Quản lý danh mục (đổi tên, sắp xếp, xoá) + nhóm tuỳ chọn món (size, topping, mức đường…). */
export function CatalogSetupModal({ initialTab = 'categories', onChanged, onClose }: Props) {
  const copy = useCatalogCopy();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [editing, setEditing] = useState<{ id: string | null; form: OptionGroupInput } | null>(null);
  const [categories, setCategories] = useState<CategoryView[]>([]);

  const loadCategories = () => void window.pos.categories.listWithCounts().then(setCategories);
  useEffect(loadCategories, []);

  if (editing) {
    return (
      <OptionGroupForm
        editing={editing}
        categories={categories}
        onBack={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          onChanged();
        }}
      />
    );
  }

  return (
    <Modal title={`Danh mục & ${copy.optionsTitle}`} subtitle={copy.subtitle} size="lg" onClose={onClose}>
      <Stack gap={14}>
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { id: 'categories', label: 'Danh mục', count: categories.length },
            { id: 'options', label: copy.optionsTab },
          ]}
        />
        {tab === 'categories' ? (
          <CategoriesTab
            categories={categories}
            onChanged={() => {
              loadCategories();
              onChanged();
            }}
          />
        ) : (
          <OptionGroupsTab categories={categories} onEdit={(id, form) => setEditing({ id, form })} onChanged={onChanged} />
        )}
      </Stack>
    </Modal>
  );
}

// ---------- Danh mục ----------

function CategoriesTab({ categories, onChanged }: { categories: CategoryView[]; onChanged: () => void }) {
  const toast = useToast();
  const copy = useCatalogCopy();
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const add = async () => {
    if (!newName.trim()) return;
    if (await run(() => window.pos.categories.create({ name: newName, parentId: null }))) setNewName('');
  };

  const move = (i: number, dir: -1 | 1) => {
    const ids = categories.map((c) => c.id);
    [ids[i], ids[i + dir]] = [ids[i + dir]!, ids[i]!];
    void run(() => window.pos.categories.reorder(ids));
  };

  const remove = async (c: CategoryView) => {
    const msg = c.productCount
      ? `Xoá danh mục "${c.name}"? ${c.productCount} ${copy.item} trong đó sẽ thành "chưa phân loại" (không bị xoá).`
      : `Xoá danh mục "${c.name}"?`;
    if (!confirm(msg)) return;
    if (await run(() => window.pos.categories.remove(c.id))) toast.success('Đã xoá danh mục');
  };

  return (
    <Stack gap={12}>
      {error && <Alert>{error}</Alert>}
      <form
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <div style={{ flex: 1 }}>
          <Input value={newName} maxLength={60} placeholder={copy.categoryPlaceholder} onChange={(e) => setNewName(e.target.value)} />
        </div>
        <Button type="submit" variant="primary" icon={Plus} disabled={!newName.trim()}>
          Thêm danh mục
        </Button>
      </form>

      {categories.length === 0 ? (
        <EmptyState icon={FolderTree} title="Chưa có danh mục" description={copy.categoryEmpty} />
      ) : (
        <ul className="setup-list">
          {categories.map((c, i) => (
            <li key={c.id}>
              {renaming?.id === c.id ? (
                <form
                  className="row"
                  style={{ gap: 6, flex: 1 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(() => window.pos.categories.rename(c.id, renaming.name)).then((ok) => ok && setRenaming(null));
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <Input size="sm" autoFocus value={renaming.name} maxLength={60} onChange={(e) => setRenaming({ id: c.id, name: e.target.value })} />
                  </div>
                  <IconButton size="sm" variant="primary" icon={Check} label="Lưu" type="submit" />
                  <IconButton size="sm" variant="ghost" icon={X} label="Huỷ" onClick={() => setRenaming(null)} />
                </form>
              ) : (
                <>
                  <div className="setup-list__main">
                    <b>{c.name}</b>
                    <span className="muted">
                      {' · '}
                      {c.productCount} {copy.item}
                    </span>
                  </div>
                  <Row gap={2}>
                    <IconButton size="sm" variant="ghost" icon={ArrowUp} label="Lên trên" disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton size="sm" variant="ghost" icon={ArrowDown} label="Xuống dưới" disabled={i === categories.length - 1} onClick={() => move(i, 1)} />
                    <IconButton size="sm" variant="ghost" icon={Pencil} label="Đổi tên" onClick={() => setRenaming({ id: c.id, name: c.name })} />
                    <IconButton size="sm" variant="danger-ghost" icon={Trash2} label="Xoá" onClick={() => void remove(c)} />
                  </Row>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted setup-hint">Thứ tự ở đây là thứ tự tab ở lưới Chọn nhanh. Gán danh mục cho {copy.item} trong form sửa {copy.item}.</p>
    </Stack>
  );
}

// ---------- Nhóm tuỳ chọn ----------

const opt = (name: string, price = 0, isDefault = false): ProductOption => ({ id: crypto.randomUUID(), name, price, isDefault });

type Template = { label: string; make: () => OptionGroupInput };
const group = (name: string, multiple: boolean, options: ProductOption[], required = !multiple): OptionGroupInput => ({
  name,
  required,
  multiple,
  maxSelect: 0,
  options,
  categoryIds: [],
  productIds: [],
  isActive: true,
});

/** Mẫu hay dùng của quán trà sữa / cà phê — bấm là có sẵn, sửa giá theo quán. */
const FNB_TEMPLATES: Template[] = [
  {
    label: 'Size',
    make: () => ({ name: 'Size', required: true, multiple: false, maxSelect: 0, options: [opt('Size M', 0, true), opt('Size L', 6000)], categoryIds: [], productIds: [], isActive: true }),
  },
  {
    label: 'Topping',
    make: () => ({
      name: 'Topping',
      required: false,
      multiple: true,
      maxSelect: 0,
      options: [opt('Trân châu đen', 5000), opt('Trân châu trắng', 5000), opt('Thạch dừa', 5000), opt('Pudding trứng', 7000), opt('Kem cheese', 10000)],
      categoryIds: [],
      productIds: [],
      isActive: true,
    }),
  },
  {
    label: 'Mức đường',
    make: () => ({
      name: 'Mức đường',
      required: true,
      multiple: false,
      maxSelect: 0,
      options: [opt('100% đường', 0, true), opt('70% đường'), opt('50% đường'), opt('30% đường'), opt('Không đường')],
      categoryIds: [],
      productIds: [],
      isActive: true,
    }),
  },
  {
    label: 'Mức đá',
    make: () => ({
      name: 'Mức đá',
      required: true,
      multiple: false,
      maxSelect: 0,
      options: [opt('Đá bình thường', 0, true), opt('Ít đá'), opt('Không đá'), opt('Nóng')],
      categoryIds: [],
      productIds: [],
      isActive: true,
    }),
  },
];

/** Nail / spa / tóc. */
const SERVICE_TEMPLATES: Template[] = [
  { label: 'Độ dài móng', make: () => group('Độ dài móng', false, [opt('Ngắn', 0, true), opt('Dài', 30000)]) },
  { label: 'Làm thêm', make: () => group('Làm thêm', true, [opt('Đính đá', 20000), opt('Vẽ hoa văn', 30000), opt('Tráng gương', 50000)]) },
];

/** Điện thoại / linh kiện. */
const DEVICE_TEMPLATES: Template[] = [
  { label: 'Dung lượng', make: () => group('Dung lượng', false, [opt('128GB', 0, true), opt('256GB', 3000000), opt('512GB', 6000000)]) },
  { label: 'Màu sắc', make: () => group('Màu sắc', false, [opt('Đen', 0, true), opt('Trắng'), opt('Xanh')]) },
];

/** Bán lẻ khác (thời trang, tạp hoá, petshop…). */
const GOODS_TEMPLATES: Template[] = [
  { label: 'Size', make: () => group('Size', false, [opt('S'), opt('M', 0, true), opt('L'), opt('XL')]) },
  { label: 'Màu sắc', make: () => group('Màu sắc', false, [opt('Đen', 0, true), opt('Trắng'), opt('Xanh')]) },
  { label: 'Gói quà', make: () => group('Gói quà', true, [opt('Gói quà', 10000)]) },
];

/** Chữ + mẫu nhanh theo loại hình — trà sữa / topping chỉ hợp quán; nail, linh kiện, bán lẻ có ví dụ riêng. */
function useCatalogCopy() {
  const shop = useShopType();
  const item = shop.itemLabel;
  if (item === 'món')
    return {
      item,
      optionsTitle: 'tuỳ chọn món',
      optionsTab: 'Tuỳ chọn món (size, topping…)',
      subtitle: 'Danh mục hiện thành tab ở màn Bán hàng; tuỳ chọn (size, topping…) hỏi khi thêm món',
      categoryPlaceholder: 'Tên danh mục mới, vd: Trà sữa, Cà phê, Trà trái cây, Đồ ăn vặt',
      categoryEmpty: 'Chia món theo nhóm để tìm nhanh ở màn Bán hàng, vd Trà sữa / Cà phê / Topping.',
      groupsEmpty: 'Vd quán trà sữa: Size (M / L +6.000), Topping (trân châu, thạch…), Mức đường, Mức đá — gắn cho danh mục Trà sữa là mọi món trong đó đều hỏi.',
      orderHint: shop.kitchen
        ? `Thứ tự nhóm = thứ tự hỏi khi thêm món và thứ tự in trên ${shop.cupLabels ? 'phiếu bếp / tem ly' : 'phiếu bếp'}. Giá tuỳ chọn cộng vào đơn giá món.`
        : 'Thứ tự nhóm = thứ tự hỏi khi thêm món. Giá tuỳ chọn cộng vào đơn giá món.',
      groupNamePlaceholder: 'Vd: Size, Topping, Mức đường',
      optionPlaceholder: 'Vd: Trân châu đen',
      one: 'Chọn một (size, đường)',
      many: 'Chọn nhiều (topping)',
      productExample: 'vd chỉ Sữa tươi trân châu mới có topping',
      templates: FNB_TEMPLATES,
    };
  if (item === 'dịch vụ')
    return {
      item,
      optionsTitle: 'tuỳ chọn dịch vụ',
      optionsTab: 'Tuỳ chọn dịch vụ (độ dài, làm thêm…)',
      subtitle: 'Danh mục hiện thành tab ở màn Bán hàng; tuỳ chọn (độ dài, làm thêm…) hỏi khi thêm dịch vụ',
      categoryPlaceholder: 'Tên danh mục mới, vd: Làm móng tay, Làm móng chân, Chăm sóc',
      categoryEmpty: 'Chia dịch vụ theo nhóm để tìm nhanh ở màn Bán hàng, vd Làm móng tay / Làm móng chân / Chăm sóc.',
      groupsEmpty: 'Vd tiệm nail: Độ dài móng (Ngắn / Dài +30.000), Làm thêm (đính đá, vẽ hoa văn…) — gắn cho danh mục là mọi dịch vụ trong đó đều hỏi.',
      orderHint: 'Thứ tự nhóm = thứ tự hỏi khi thêm dịch vụ. Giá tuỳ chọn cộng vào đơn giá dịch vụ.',
      groupNamePlaceholder: 'Vd: Độ dài móng, Làm thêm',
      optionPlaceholder: 'Vd: Đính đá',
      one: 'Chọn một (độ dài)',
      many: 'Chọn nhiều (làm thêm)',
      productExample: 'vd chỉ Sơn gel mới có tráng gương',
      templates: SERVICE_TEMPLATES,
    };
  const w = shop.warranty;
  return {
    item,
    optionsTitle: w ? 'phiên bản' : 'phân loại',
    optionsTab: w ? 'Phiên bản (dung lượng, màu…)' : 'Phân loại (size, màu…)',
    subtitle: w
      ? 'Danh mục hiện thành tab ở màn Bán hàng; phiên bản (dung lượng, màu…) hỏi khi thêm sản phẩm'
      : 'Danh mục hiện thành tab ở màn Bán hàng; phân loại (size, màu…) hỏi khi thêm sản phẩm',
    categoryPlaceholder: w ? 'Tên danh mục mới, vd: Điện thoại, Laptop, Phụ kiện' : 'Tên danh mục mới, vd: Sữa, Bánh kẹo, Đồ uống, Hoá mỹ phẩm',
    categoryEmpty: w
      ? 'Chia sản phẩm theo nhóm để tìm nhanh ở màn Bán hàng, vd Điện thoại / Laptop / Phụ kiện.'
      : 'Chia sản phẩm theo nhóm để tìm nhanh ở màn Bán hàng, vd Sữa / Bánh kẹo / Đồ uống.',
    groupsEmpty: w
      ? 'Vd: Dung lượng (128GB / 256GB +3.000.000), Màu sắc — gắn cho danh mục là mọi sản phẩm trong đó đều hỏi. Hàng quản lý serial nên tạo mỗi phiên bản thành một sản phẩm riêng.'
      : 'Vd: Size (S / M / L), Màu sắc, Gói quà (+10.000) — gắn cho danh mục là mọi sản phẩm trong đó đều hỏi. Chỉ cần khi một sản phẩm có nhiều lựa chọn; tồn kho vẫn tính chung.',
    orderHint: 'Thứ tự nhóm = thứ tự hỏi khi thêm sản phẩm. Giá lựa chọn cộng vào đơn giá sản phẩm.',
    groupNamePlaceholder: w ? 'Vd: Dung lượng, Màu sắc' : 'Vd: Size, Màu sắc',
    optionPlaceholder: w ? 'Vd: 256GB' : 'Vd: Size M',
    one: 'Chọn một (size, màu)',
    many: 'Chọn nhiều (gói quà, phụ kiện kèm)',
    productExample: w ? 'vd chỉ iPhone 15 mới có lựa chọn dung lượng' : 'vd chỉ Áo thun mới có size',
    templates: w ? DEVICE_TEMPLATES : GOODS_TEMPLATES,
  };
}

const EMPTY: () => OptionGroupInput = () => ({ name: '', required: false, multiple: true, maxSelect: 0, options: [opt('')], categoryIds: [], productIds: [], isActive: true });

const toInput = (g: OptionGroup): OptionGroupInput => ({
  name: g.name,
  required: g.required,
  multiple: g.multiple,
  maxSelect: g.maxSelect,
  options: g.options,
  categoryIds: g.categoryIds,
  productIds: g.productIds,
  isActive: g.isActive,
});

function OptionGroupsTab({
  categories,
  onEdit,
  onChanged,
}: {
  categories: CategoryView[];
  onEdit: (id: string | null, form: OptionGroupInput) => void;
  onChanged: () => void;
}) {
  const copy = useCatalogCopy();
  const toast = useToast();
  const [groups, setGroups] = useState<OptionGroup[] | null>(null);
  const load = () => void window.pos.options.list().then(setGroups);
  useEffect(load, []);

  const catName = (id: string) => categories.find((c) => c.id === id)?.name;

  const move = async (i: number, dir: -1 | 1) => {
    if (!groups) return;
    const ids = groups.map((g) => g.id);
    [ids[i], ids[i + dir]] = [ids[i + dir]!, ids[i]!];
    await window.pos.options.reorder(ids);
    load();
    onChanged();
  };

  const remove = async (g: OptionGroup) => {
    if (!confirm(`Xoá nhóm "${g.name}"? Đơn cũ vẫn giữ tuỳ chọn đã bán.`)) return;
    try {
      await window.pos.options.remove(g.id);
      load();
      onChanged();
    } catch (e) {
      toast.error('Không xoá được', (e as Error).message);
    }
  };

  return (
    <Stack gap={12}>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        <Button variant="primary" icon={Plus} onClick={() => onEdit(null, EMPTY())}>
          Thêm nhóm
        </Button>
        <span className="muted" style={{ fontSize: 13 }}>
          Mẫu nhanh:
        </span>
        {copy.templates.map((t) => (
          <Button key={t.label} size="sm" icon={ListPlus} onClick={() => onEdit(null, t.make())}>
            {t.label}
          </Button>
        ))}
      </Row>

      {groups && groups.length === 0 ? (
        <EmptyState
          icon={ListPlus}
          title={`Chưa có nhóm ${copy.optionsTitle}`}
          description={copy.groupsEmpty}
        />
      ) : (
        <ul className="setup-list">
          {(groups ?? []).map((g, i) => {
            const scope = [...g.categoryIds.map(catName).filter(Boolean), g.productIds.length ? `${g.productIds.length} ${copy.item} riêng` : null].filter(Boolean);
            return (
              <li key={g.id}>
                <div className="setup-list__main">
                  <b>{g.name}</b> <span className="muted">· {g.multiple ? (g.maxSelect ? `chọn tối đa ${g.maxSelect}` : 'chọn nhiều') : 'chọn một'}</span>{' '}
                  {g.required && <Badge tone="warning">Bắt buộc</Badge>} {!g.isActive && <Badge tone="neutral">Tạm tắt</Badge>}
                  <div className="muted setup-list__sub">{g.options.map((o) => (o.price ? `${o.name} +${formatVnd(o.price)}` : o.name)).join(' · ')}</div>
                  <div className={scope.length ? 'setup-list__sub' : 'setup-list__sub text-warning'}>
                    {scope.length ? `Áp dụng: ${scope.join(', ')}` : `Chưa gắn danh mục / ${copy.item} nào — chưa hiện khi bán`}
                  </div>
                </div>
                <Row gap={2}>
                  <IconButton size="sm" variant="ghost" icon={ArrowUp} label="Lên trên" disabled={i === 0} onClick={() => void move(i, -1)} />
                  <IconButton size="sm" variant="ghost" icon={ArrowDown} label="Xuống dưới" disabled={i === (groups?.length ?? 0) - 1} onClick={() => void move(i, 1)} />
                  <IconButton size="sm" variant="ghost" icon={Pencil} label="Sửa" onClick={() => onEdit(g.id, toInput(g))} />
                  <IconButton size="sm" variant="danger-ghost" icon={Trash2} label="Xoá" onClick={() => void remove(g)} />
                </Row>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted setup-hint">{copy.orderHint}</p>
    </Stack>
  );
}

function OptionGroupForm({
  editing,
  categories,
  onBack,
  onSaved,
}: {
  editing: { id: string | null; form: OptionGroupInput };
  categories: CategoryView[];
  onBack: () => void;
  onSaved: () => void;
}) {
  const copy = useCatalogCopy();
  const toast = useToast();
  const [f, setF] = useState(editing.form);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [productSearch, setProductSearch] = useState('');

  useEffect(() => void window.pos.products.list({}).then(setProducts), []);

  const set = (patch: Partial<OptionGroupInput>) => {
    setF((cur) => ({ ...cur, ...patch }));
    setError(null);
  };
  const setOption = (i: number, patch: Partial<ProductOption>) =>
    set({
      options: f.options.map((o, j) => {
        if (j === i) return { ...o, ...patch };
        // Nhóm chọn một: chỉ một mặc định
        return patch.isDefault && !f.multiple ? { ...o, isDefault: false } : o;
      }),
    });
  const toggleId = (key: 'categoryIds' | 'productIds', id: string, on: boolean) => set({ [key]: on ? [...f[key], id] : f[key].filter((x) => x !== id) });

  const shownProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const chosen = products.filter((p) => f.productIds.includes(p.id));
    if (!q) return chosen;
    return [...chosen, ...products.filter((p) => !f.productIds.includes(p.id) && p.name.toLowerCase().includes(q)).slice(0, 20)];
  }, [products, productSearch, f.productIds]);

  const save = async () => {
    const form = { ...f, options: f.options.filter((o) => o.name.trim() || o.price) };
    const err = optionGroupError(form);
    if (err) return setError(err);
    setBusy(true);
    try {
      await window.pos.options.save(editing.id, form);
      toast.success(editing.id ? 'Đã lưu nhóm tuỳ chọn' : 'Đã thêm nhóm tuỳ chọn');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={editing.id ? `Sửa nhóm "${editing.form.name}"` : `Thêm nhóm ${copy.optionsTitle}`}
      size="lg"
      dismissable={false}
      onClose={onBack}
      onSubmit={() => void save()}
      footer={
        <>
          <Button variant="ghost" onClick={onBack}>
            Quay lại
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            Lưu
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <Alert>{error}</Alert>}
        <FormGrid>
          <Field label="Tên nhóm" required>
            <Input autoFocus={!editing.form.name} value={f.name} maxLength={40} placeholder={copy.groupNamePlaceholder} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Cách chọn">
            <Segmented<'one' | 'many'>
              value={f.multiple ? 'many' : 'one'}
              onChange={(v) =>
                set(
                  v === 'many'
                    ? { multiple: true }
                    : { multiple: false, maxSelect: 0, options: f.options.map((o, i) => ({ ...o, isDefault: o.isDefault && f.options.findIndex((x) => x.isDefault) === i })) },
                )
              }
              items={[
                { id: 'one', label: copy.one },
                { id: 'many', label: copy.many },
              ]}
            />
          </Field>
          {f.multiple && (
            <Field label="Tối đa bao nhiêu lựa chọn" hint="0 = không giới hạn">
              <NumberInput min={0} max={40} value={f.maxSelect} onChange={(v) => set({ maxSelect: v })} />
            </Field>
          )}
          <Field label=" ">
            <Checkbox label="Bắt buộc chọn (không cho bỏ trống)" checked={f.required} onChange={(v) => set({ required: v })} />
          </Field>
        </FormGrid>

        <div>
          <Row gap={8} style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <b>Các lựa chọn</b>
            <Button size="sm" icon={Plus} onClick={() => set({ options: [...f.options, opt('')] })}>
              Thêm lựa chọn
            </Button>
          </Row>
          <div className="option-rows">
            <div className="option-rows__head muted">
              <span>Tên</span>
              <span>Giá cộng thêm</span>
              <span>Chọn sẵn</span>
              <span />
            </div>
            {f.options.map((o, i) => (
              <div key={o.id} className="option-rows__row">
                <Input size="sm" value={o.name} maxLength={40} placeholder={copy.optionPlaceholder} onChange={(e) => setOption(i, { name: e.target.value })} aria-label="Tên lựa chọn" />
                <MoneyInput size="sm" value={o.price} onChange={(v) => setOption(i, { price: v })} aria-label="Giá cộng thêm" />
                <Checkbox label="" checked={o.isDefault} onChange={(v) => setOption(i, { isDefault: v })} aria-label="Chọn sẵn" />
                <IconButton size="sm" variant="danger-ghost" icon={X} label="Bỏ lựa chọn" disabled={f.options.length === 1} onClick={() => set({ options: f.options.filter((_, j) => j !== i) })} />
              </div>
            ))}
          </div>
        </div>

        <div>
          <b>Áp dụng cho danh mục</b>
          <p className="muted setup-hint" style={{ margin: '2px 0 8px' }}>
            Mọi {copy.item} trong danh mục đã chọn sẽ hỏi nhóm này khi bán (kể cả {copy.item} thêm sau).
          </p>
          {categories.length === 0 ? (
            <p className="muted setup-hint">Chưa có danh mục — tạo ở tab Danh mục, hoặc chọn từng {copy.item} bên dưới.</p>
          ) : (
            <div className="scope-grid">
              {categories.map((c) => (
                <Checkbox key={c.id} label={`${c.name} (${c.productCount})`} checked={f.categoryIds.includes(c.id)} onChange={(v) => toggleId('categoryIds', c.id, v)} />
              ))}
            </div>
          )}
        </div>

        <div>
          <b>Thêm từng {copy.item} riêng</b>
          <p className="muted setup-hint" style={{ margin: '2px 0 8px' }}>
            Cho {copy.item} nằm ngoài các danh mục trên ({copy.productExample}).
          </p>
          <Input size="sm" value={productSearch} placeholder={`Gõ tên ${copy.item} để tìm…`} onChange={(e) => setProductSearch(e.target.value)} />
          {shownProducts.length > 0 && (
            <div className="scope-grid" style={{ marginTop: 8 }}>
              {shownProducts.map((p) => (
                <Checkbox key={p.id} label={p.name} checked={f.productIds.includes(p.id)} onChange={(v) => toggleId('productIds', p.id, v)} />
              ))}
            </div>
          )}
        </div>

        <Checkbox label="Đang dùng (bỏ chọn để tạm tắt nhóm này khi bán)" checked={f.isActive} onChange={(v) => set({ isActive: v })} />
      </Stack>
    </Modal>
  );
}
