import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, FolderTree, ListPlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { optionGroupError, type OptionGroup, type Product, type ProductOption } from '@pos/shared-types';
import type { CategoryView, OptionGroupInput } from '@shared/ipc';
import { Alert, Badge, Button, Checkbox, EmptyState, Field, FormGrid, IconButton, Input, Modal, MoneyInput, NumberInput, Row, Segmented, Stack, Tabs, formatVnd, useToast } from '@pos/ui';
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
    <Modal title="Danh mục & tuỳ chọn món" subtitle="Danh mục hiện thành tab ở màn Bán hàng; tuỳ chọn (size, topping…) hỏi khi thêm món" size="lg" onClose={onClose}>
      <Stack gap={14}>
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { id: 'categories', label: 'Danh mục', count: categories.length },
            { id: 'options', label: 'Tuỳ chọn món (size, topping…)' },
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
      ? `Xoá danh mục "${c.name}"? ${c.productCount} sản phẩm trong đó sẽ thành "chưa phân loại" (không bị xoá).`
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
          <Input value={newName} maxLength={60} placeholder="Tên danh mục mới, vd: Trà sữa, Cà phê, Trà trái cây, Đồ ăn vặt" onChange={(e) => setNewName(e.target.value)} />
        </div>
        <Button type="submit" variant="primary" icon={Plus} disabled={!newName.trim()}>
          Thêm danh mục
        </Button>
      </form>

      {categories.length === 0 ? (
        <EmptyState icon={FolderTree} title="Chưa có danh mục" description="Chia món theo nhóm để tìm nhanh ở màn Bán hàng, vd Trà sữa / Cà phê / Topping." />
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
                    <span className="muted"> · {c.productCount} sản phẩm</span>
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
      <p className="muted setup-hint">Thứ tự ở đây là thứ tự tab ở lưới Chọn nhanh. Gán danh mục cho món trong form sửa sản phẩm.</p>
    </Stack>
  );
}

// ---------- Nhóm tuỳ chọn ----------

const opt = (name: string, price = 0, isDefault = false): ProductOption => ({ id: crypto.randomUUID(), name, price, isDefault });

/** Mẫu hay dùng của quán trà sữa / cà phê — bấm là có sẵn, sửa giá theo quán. */
const TEMPLATES: { label: string; make: () => OptionGroupInput }[] = [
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
        {TEMPLATES.map((t) => (
          <Button key={t.label} size="sm" icon={ListPlus} onClick={() => onEdit(null, t.make())}>
            {t.label}
          </Button>
        ))}
      </Row>

      {groups && groups.length === 0 ? (
        <EmptyState
          icon={ListPlus}
          title="Chưa có nhóm tuỳ chọn"
          description="Vd quán trà sữa: Size (M / L +6.000), Topping (trân châu, thạch…), Mức đường, Mức đá — gắn cho danh mục Trà sữa là mọi món trong đó đều hỏi."
        />
      ) : (
        <ul className="setup-list">
          {(groups ?? []).map((g, i) => {
            const scope = [...g.categoryIds.map(catName).filter(Boolean), g.productIds.length ? `${g.productIds.length} món riêng` : null].filter(Boolean);
            return (
              <li key={g.id}>
                <div className="setup-list__main">
                  <b>{g.name}</b> <span className="muted">· {g.multiple ? (g.maxSelect ? `chọn tối đa ${g.maxSelect}` : 'chọn nhiều') : 'chọn một'}</span>{' '}
                  {g.required && <Badge tone="warning">Bắt buộc</Badge>} {!g.isActive && <Badge tone="neutral">Tạm tắt</Badge>}
                  <div className="muted setup-list__sub">{g.options.map((o) => (o.price ? `${o.name} +${formatVnd(o.price)}` : o.name)).join(' · ')}</div>
                  <div className={scope.length ? 'setup-list__sub' : 'setup-list__sub text-warning'}>
                    {scope.length ? `Áp dụng: ${scope.join(', ')}` : 'Chưa gắn danh mục / món nào — chưa hiện khi bán'}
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
      <p className="muted setup-hint">Thứ tự nhóm = thứ tự hỏi khi thêm món và thứ tự in trên phiếu bếp / tem ly. Giá tuỳ chọn cộng vào đơn giá món.</p>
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
      title={editing.id ? `Sửa nhóm "${editing.form.name}"` : 'Thêm nhóm tuỳ chọn'}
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
            <Input autoFocus={!editing.form.name} value={f.name} maxLength={40} placeholder="Vd: Size, Topping, Mức đường" onChange={(e) => set({ name: e.target.value })} />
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
                { id: 'one', label: 'Chọn một (size, đường)' },
                { id: 'many', label: 'Chọn nhiều (topping)' },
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
                <Input size="sm" value={o.name} maxLength={40} placeholder="Vd: Trân châu đen" onChange={(e) => setOption(i, { name: e.target.value })} aria-label="Tên lựa chọn" />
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
            Mọi món trong danh mục đã chọn sẽ hỏi nhóm này khi bán (kể cả món thêm sau).
          </p>
          {categories.length === 0 ? (
            <p className="muted setup-hint">Chưa có danh mục — tạo ở tab Danh mục, hoặc chọn từng món bên dưới.</p>
          ) : (
            <div className="scope-grid">
              {categories.map((c) => (
                <Checkbox key={c.id} label={`${c.name} (${c.productCount})`} checked={f.categoryIds.includes(c.id)} onChange={(v) => toggleId('categoryIds', c.id, v)} />
              ))}
            </div>
          )}
        </div>

        <div>
          <b>Thêm từng món riêng</b>
          <p className="muted setup-hint" style={{ margin: '2px 0 8px' }}>
            Cho món nằm ngoài các danh mục trên (vd chỉ Sữa tươi trân châu mới có topping).
          </p>
          <Input size="sm" value={productSearch} placeholder="Gõ tên món để tìm…" onChange={(e) => setProductSearch(e.target.value)} />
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
