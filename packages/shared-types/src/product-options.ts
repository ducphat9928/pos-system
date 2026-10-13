import type { ID, SyncMeta, VND } from './common.js';
import type { Product } from './catalog.js';

/**
 * Tuỳ chọn món (F&B): Size, Topping, Mức đường, Mức đá…
 * Mỗi nhóm gắn cho cả danh mục (vd "Trà sữa") và / hoặc từng món. Bán món → chọn tuỳ chọn,
 * đơn giá dòng = giá món + giá các tuỳ chọn; tuỳ chọn được chụp lại trên dòng đơn (OrderItem.options)
 * để sửa / xoá nhóm sau này không làm đổi hoá đơn cũ.
 */
export interface ProductOption {
  /** Id cố định trong nhóm (để giữ lựa chọn mặc định khi đổi tên / giá). */
  id: string;
  name: string;
  /** Giá cộng thêm; 0 = miễn phí (vd "Ít đá"). */
  price: VND;
  /** Chọn sẵn khi thêm món (vd Size M, 100% đường). */
  isDefault: boolean;
}

export interface OptionGroup extends SyncMeta {
  name: string;
  /** Bắt buộc chọn ít nhất một (Size, Mức đường). */
  required: boolean;
  /** Chọn được nhiều (Topping); false = chỉ chọn một (Size). */
  multiple: boolean;
  /** Tối đa bao nhiêu lựa chọn khi chọn nhiều; 0 = không giới hạn. */
  maxSelect: number;
  options: ProductOption[];
  /** Áp dụng cho mọi món trong các danh mục này… */
  categoryIds: ID[];
  /** …và cho từng món này (món chưa phân loại / ngoại lệ). */
  productIds: ID[];
  sortOrder: number;
  isActive: boolean;
}

/** Tuỳ chọn đã chọn, chụp lại trên dòng đơn. */
export interface OrderItemOption {
  /** Tên nhóm lúc bán (vd "Topping"). */
  group: string;
  name: string;
  price: VND;
}

export const MAX_OPTION_GROUPS_PER_ITEM = 10;
export const MAX_OPTIONS_PER_ITEM = 20;

/** Các nhóm đang dùng áp cho một món, theo thứ tự hiển thị. */
export function groupsForProduct(groups: OptionGroup[], product: Pick<Product, 'id' | 'categoryId'>): OptionGroup[] {
  return groups.filter(
    (g) => g.isActive && g.options.length > 0 && (g.productIds.includes(product.id) || (product.categoryId !== null && g.categoryIds.includes(product.categoryId))),
  );
}

/** Lựa chọn mặc định của các nhóm (id nhóm → id tuỳ chọn). */
export function defaultSelection(groups: OptionGroup[]): Record<ID, string[]> {
  const out: Record<ID, string[]> = {};
  for (const g of groups) {
    const ids = g.options.filter((o) => o.isDefault).map((o) => o.id);
    out[g.id] = g.multiple ? ids : ids.slice(0, 1);
  }
  return out;
}

/** Kiểm lựa chọn theo luật nhóm — trả về câu lỗi đầu tiên hoặc null. */
export function selectionError(groups: OptionGroup[], selected: Record<ID, string[]>): string | null {
  for (const g of groups) {
    const n = (selected[g.id] ?? []).length;
    if (g.required && n === 0) return `Chọn ${g.name.toLowerCase()}`;
    if (!g.multiple && n > 1) return `${g.name}: chỉ chọn một`;
    if (g.multiple && g.maxSelect > 0 && n > g.maxSelect) return `${g.name}: tối đa ${g.maxSelect} lựa chọn`;
  }
  return null;
}

/** Lựa chọn → danh sách chụp lại trên dòng đơn (theo thứ tự nhóm, rồi thứ tự tuỳ chọn). */
export function selectionToOptions(groups: OptionGroup[], selected: Record<ID, string[]>): OrderItemOption[] {
  return groups.flatMap((g) => {
    const ids = selected[g.id] ?? [];
    return g.options.filter((o) => ids.includes(o.id)).map((o) => ({ group: g.name, name: o.name, price: o.price }));
  });
}

export const optionsTotal = (options: readonly OrderItemOption[] | null | undefined): VND => (options ?? []).reduce((s, o) => s + o.price, 0);

/** "Size L, Trân châu đen, 50% đường" — in trên phiếu bếp, tem ly, hoá đơn. */
export function optionsLabel(options: readonly OrderItemOption[] | null | undefined): string {
  return (options ?? []).map((o) => o.name).join(', ');
}

/** Khoá so sánh hai dòng có cùng tuỳ chọn hay không (gộp số lượng khi gọi thêm cùng món). */
export function optionsKey(options: readonly OrderItemOption[] | null | undefined): string {
  return (options ?? []).map((o) => `${o.group}\u0001${o.name}\u0001${o.price}`).join('\u0002');
}

/** Tuỳ chọn + ghi chú gộp một dòng cho phiếu bếp / tem ly: "Size L, Trân châu · ít đá". */
export function optionsWithNote(options: readonly OrderItemOption[] | null | undefined, note: string | null | undefined): string | null {
  return [optionsLabel(options), note?.trim()].filter(Boolean).join(' · ') || null;
}

const money = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000_000;

/** Kiểm nhóm tuỳ chọn trước khi lưu — trả về câu lỗi đầu tiên hoặc null. */
export function optionGroupError(g: Pick<OptionGroup, 'name' | 'required' | 'multiple' | 'maxSelect' | 'options' | 'categoryIds' | 'productIds'>): string | null {
  if (!g.name.trim()) return 'Nhập tên nhóm';
  if (g.name.trim().length > 40) return 'Tên nhóm tối đa 40 ký tự';
  if (!Array.isArray(g.options) || g.options.length === 0) return 'Thêm ít nhất một lựa chọn';
  if (g.options.length > 40) return 'Tối đa 40 lựa chọn mỗi nhóm';
  const names = new Set<string>();
  for (const [i, o] of g.options.entries()) {
    const n = `Lựa chọn ${i + 1}`;
    const name = o.name.trim();
    if (!name) return `${n}: nhập tên`;
    if (name.length > 40) return `${n}: tên tối đa 40 ký tự`;
    if (names.has(name.toLowerCase())) return `Trùng lựa chọn "${name}"`;
    names.add(name.toLowerCase());
    if (!money(o.price)) return `${n}: giá không hợp lệ`;
  }
  if (!g.multiple && g.options.filter((o) => o.isDefault).length > 1) return 'Nhóm chọn một chỉ có một lựa chọn mặc định';
  if (!Number.isInteger(g.maxSelect) || g.maxSelect < 0 || g.maxSelect > 40) return 'Số lựa chọn tối đa từ 0 đến 40';
  if (g.multiple && g.maxSelect > 0 && g.options.filter((o) => o.isDefault).length > g.maxSelect) return 'Số lựa chọn mặc định vượt quá tối đa';
  if (!Array.isArray(g.categoryIds) || !Array.isArray(g.productIds)) return 'Phạm vi áp dụng không hợp lệ';
  if (g.categoryIds.length + g.productIds.length > 500) return 'Áp dụng cho quá nhiều danh mục / món';
  return null;
}

/**
 * Làm sạch tuỳ chọn gửi lên từ giao diện (dòng đơn). Không đối chiếu với nhóm hiện tại — giống đơn giá,
 * thu ngân được quyền sửa; chỉ chặn dữ liệu hỏng / quá dài.
 */
export function cleanItemOptions(raw: unknown): OrderItemOption[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('Tuỳ chọn món không hợp lệ');
  if (raw.length > MAX_OPTIONS_PER_ITEM) throw new Error(`Tối đa ${MAX_OPTIONS_PER_ITEM} tuỳ chọn mỗi món`);
  return raw.map((o) => {
    const x = o as Partial<OrderItemOption>;
    const group = typeof x.group === 'string' ? x.group.trim().slice(0, 40) : '';
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 40) : '';
    if (!name || !money(x.price)) throw new Error('Tuỳ chọn món không hợp lệ');
    return { group, name, price: x.price };
  });
}

/** Đọc cột JSON options của order_items (null / hỏng → không có tuỳ chọn). */
export function parseItemOptions(json: string | null | undefined): OrderItemOption[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v as OrderItemOption[]) : [];
  } catch {
    return [];
  }
}
