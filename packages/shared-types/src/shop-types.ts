/**
 * Loại hình + quy mô cửa hàng — tách riêng với gói cước:
 * - gói cước quyết định shop được DÙNG tính năng gì (trả tiền);
 * - loại hình + quy mô quyết định gợi ý gói / thiết bị lúc tạo shop và app HIỂN THỊ thế nào cho hợp nghề.
 * Thêm loại mới: thêm vào SHOP_TYPES rồi thêm giá trị vào CHECK của cột tenants.shop_type (migration mới).
 */
export type ShopType = 'cafe' | 'restaurant' | 'beauty' | 'karaoke' | 'phone' | 'petshop' | 'grocery' | 'fashion' | 'other';
export type ShopScale = 'small' | 'medium' | 'large';
export type BillingCycle = 'monthly' | 'semiannual' | 'yearly';

/** Trùng device_models.type ở backend. */
export type DeviceKind =
  | 'printer_k80'
  | 'printer_label'
  | 'scanner'
  | 'cash_drawer'
  | 'pos_pc'
  | 'display'
  | 'iot'
  | 'other'
  // Vật tư tiêu hao (bán theo số lượng)
  | 'paper'
  | 'label_paper'
  | 'accessory';

/** [loại thiết bị, số lượng] */
type Kit = [DeviceKind, number][];

export interface ShopTypePreset {
  label: string;
  emoji: string;
  /** Ví dụ loại shop — hiện dưới tên ở ô chọn. */
  examples: string;
  /** Nhóm gói phù hợp (plans.vertical). */
  vertical: 'retail' | 'fnb';
  /** Gói gợi ý theo quy mô (plans.code). */
  plans: Record<ShopScale, string>;
  /** Thiết bị gợi ý theo quy mô. */
  devices: Record<ShopScale, Kit>;
  /** Màn hình app mở lên đầu tiên (chỉ dùng 'tables' khi gói có sơ đồ bàn). */
  startPage: 'sales' | 'tables';
  /** Tên gọi chỗ ngồi trên app: quán ăn "Bàn", tiệm nail / spa "Ghế". */
  seatLabel: string;
  /** Có bếp / bar nhận phiếu gọi món — nail / spa thì không, dù dùng gói F&B. */
  kitchen: boolean;
  /** Tên gọi mặt hàng trên app (chữ thường): quán "món", tiệm nail / spa "dịch vụ", bán lẻ "sản phẩm". */
  itemLabel: string;
  /** Tên mục danh mục hàng trên app: quán "Thực đơn", nail / spa "Dịch vụ", bán lẻ "Sản phẩm". */
  catalogLabel: string;
  /** In tem dán ly (cafe / trà sữa). */
  cupLabels: boolean;
  /** Khách quét mã QR tại bàn / phòng để tự gọi món (vẫn cần gói có qrOrder). */
  qrOrder: boolean;
  /** Hàng có mã vạch: ô quét mã, in tem mã vạch, máy in tem. */
  barcode: boolean;
  /** Hàng có bảo hành / serial / thông số kỹ thuật (điện thoại, linh kiện). */
  warranty: boolean;
  /** Ví dụ ô "Dịch vụ / ghi chú" khi đặt chỗ. */
  bookingExample: string;
}

export const SHOP_SCALES: Record<ShopScale, { label: string; hint: string }> = {
  small: { label: 'Nhỏ', hint: '1 quầy, vài nhân viên' },
  medium: { label: 'Vừa', hint: '2–3 quầy hoặc có bếp / kho riêng' },
  large: { label: 'Lớn', hint: 'Nhiều quầy, đông nhân viên' },
};

export const SHOP_TYPES: Record<ShopType, ShopTypePreset> = {
  cafe: {
    label: 'Cafe / trà sữa',
    emoji: '☕',
    examples: 'Quán cafe, trà sữa, nước ép',
    vertical: 'fnb',
    plans: { small: 'fnb_basic', medium: 'fnb_pro', large: 'fnb_pro' },
    devices: {
      small: [['printer_k80', 1], ['cash_drawer', 1]],
      medium: [['pos_pc', 1], ['printer_k80', 2], ['cash_drawer', 1], ['iot', 1]],
      large: [['pos_pc', 2], ['printer_k80', 3], ['cash_drawer', 2], ['display', 1], ['iot', 1]],
    },
    startPage: 'tables',
    seatLabel: 'Bàn',
    kitchen: true,
    itemLabel: 'món',
    catalogLabel: 'Thực đơn',
    cupLabels: true,
    qrOrder: true,
    barcode: false,
    warranty: false,
    bookingExample: 'Sinh nhật 10 người, cần bàn gần cửa sổ',
  },
  restaurant: {
    label: 'Quán ăn',
    emoji: '🍜',
    examples: 'Quán ăn, nhà hàng, quán nhậu',
    vertical: 'fnb',
    plans: { small: 'fnb_basic', medium: 'fnb_pro', large: 'fnb_pro' },
    devices: {
      small: [['printer_k80', 2], ['cash_drawer', 1]],
      medium: [['pos_pc', 1], ['printer_k80', 2], ['cash_drawer', 1], ['iot', 1]],
      large: [['pos_pc', 2], ['printer_k80', 3], ['cash_drawer', 2], ['display', 1], ['iot', 1]],
    },
    startPage: 'tables',
    seatLabel: 'Bàn',
    kitchen: true,
    itemLabel: 'món',
    catalogLabel: 'Thực đơn',
    cupLabels: false,
    qrOrder: true,
    barcode: false,
    warranty: false,
    bookingExample: 'Tiệc 12 người, đặt trước lẩu thái',
  },
  beauty: {
    label: 'Nail / spa / tóc',
    emoji: '💅',
    examples: 'Tiệm nail, spa, salon tóc, barber',
    vertical: 'fnb',
    plans: { small: 'fnb_basic', medium: 'fnb_pro', large: 'fnb_pro' },
    devices: {
      small: [['printer_k80', 1]],
      medium: [['printer_k80', 1], ['cash_drawer', 1], ['iot', 1]],
      large: [['pos_pc', 1], ['printer_k80', 1], ['cash_drawer', 1], ['display', 1], ['iot', 1]],
    },
    startPage: 'tables',
    seatLabel: 'Ghế',
    kitchen: false,
    itemLabel: 'dịch vụ',
    catalogLabel: 'Dịch vụ',
    cupLabels: false,
    qrOrder: false,
    barcode: false,
    warranty: false,
    bookingExample: 'Sơn gel + đắp móng',
  },
  karaoke: {
    label: 'Karaoke / bida / game',
    emoji: '🎤',
    examples: 'Karaoke, bida, phòng game, PlayStation',
    vertical: 'fnb',
    // Tính tiền theo giờ có ở cả hai gói F&B; đông phòng thì cần nhiều máy + loa báo tiền
    plans: { small: 'fnb_basic', medium: 'fnb_pro', large: 'fnb_pro' },
    devices: {
      small: [['printer_k80', 1], ['cash_drawer', 1]],
      medium: [['pos_pc', 1], ['printer_k80', 2], ['cash_drawer', 1], ['iot', 1]],
      large: [['pos_pc', 2], ['printer_k80', 3], ['cash_drawer', 2], ['display', 1], ['iot', 1]],
    },
    startPage: 'tables',
    seatLabel: 'Phòng',
    kitchen: true,
    itemLabel: 'món',
    catalogLabel: 'Thực đơn',
    cupLabels: false,
    qrOrder: true,
    barcode: false,
    warranty: false,
    bookingExample: 'Sinh nhật 8 người, phòng VIP 3 giờ',
  },
  phone: {
    label: 'Điện thoại / linh kiện',
    emoji: '📱',
    examples: 'Điện thoại, laptop, linh kiện PC, điện máy',
    vertical: 'retail',
    // Cần Serial / IMEI → luôn gói Nâng cao
    plans: { small: 'retail_pro', medium: 'retail_pro', large: 'retail_pro' },
    devices: {
      small: [['printer_k80', 1], ['scanner', 1], ['cash_drawer', 1]],
      medium: [['pos_pc', 1], ['printer_k80', 1], ['scanner', 1], ['printer_label', 1], ['cash_drawer', 1]],
      large: [['pos_pc', 2], ['printer_k80', 2], ['scanner', 2], ['printer_label', 1], ['cash_drawer', 2]],
    },
    startPage: 'sales',
    seatLabel: 'Bàn',
    kitchen: false,
    itemLabel: 'sản phẩm',
    catalogLabel: 'Sản phẩm',
    cupLabels: false,
    qrOrder: false,
    barcode: true,
    warranty: true,
    bookingExample: 'Xem máy iPhone 15, hẹn cài đặt',
  },
  petshop: {
    label: 'Petshop',
    emoji: '🐶',
    examples: 'Thức ăn, phụ kiện thú cưng, tắm / cắt tỉa',
    vertical: 'retail',
    // Thức ăn có hạn dùng → gói Nâng cao (lô / hạn dùng)
    plans: { small: 'retail_pro', medium: 'retail_pro', large: 'retail_pro' },
    devices: {
      small: [['printer_k80', 1], ['scanner', 1], ['cash_drawer', 1]],
      medium: [['printer_k80', 1], ['scanner', 1], ['printer_label', 1], ['cash_drawer', 1], ['iot', 1]],
      large: [['pos_pc', 2], ['printer_k80', 2], ['scanner', 2], ['printer_label', 1], ['cash_drawer', 2]],
    },
    startPage: 'sales',
    seatLabel: 'Bàn',
    kitchen: false,
    itemLabel: 'sản phẩm',
    catalogLabel: 'Sản phẩm',
    cupLabels: false,
    qrOrder: false,
    barcode: true,
    warranty: false,
    bookingExample: 'Tắm + cắt tỉa cho chó 5kg',
  },
  grocery: {
    label: 'Tạp hoá / mỹ phẩm',
    emoji: '🛒',
    examples: 'Tạp hoá, siêu thị mini, mỹ phẩm, nhà thuốc',
    vertical: 'retail',
    plans: { small: 'retail_basic', medium: 'retail_pro', large: 'retail_pro' },
    devices: {
      small: [['printer_k80', 1], ['scanner', 1], ['cash_drawer', 1]],
      medium: [['pos_pc', 1], ['printer_k80', 1], ['scanner', 1], ['printer_label', 1], ['cash_drawer', 1], ['iot', 1]],
      large: [['pos_pc', 2], ['printer_k80', 2], ['scanner', 2], ['printer_label', 1], ['cash_drawer', 2], ['display', 1]],
    },
    startPage: 'sales',
    seatLabel: 'Bàn',
    kitchen: false,
    itemLabel: 'sản phẩm',
    catalogLabel: 'Sản phẩm',
    cupLabels: false,
    qrOrder: false,
    barcode: true,
    warranty: false,
    bookingExample: 'Giữ hàng, khách qua lấy chiều',
  },
  fashion: {
    label: 'Thời trang',
    emoji: '👕',
    examples: 'Quần áo, giày dép, túi xách',
    vertical: 'retail',
    plans: { small: 'retail_basic', medium: 'retail_pro', large: 'retail_pro' },
    devices: {
      small: [['printer_k80', 1], ['scanner', 1]],
      medium: [['printer_k80', 1], ['scanner', 1], ['printer_label', 1], ['cash_drawer', 1]],
      large: [['pos_pc', 1], ['printer_k80', 2], ['scanner', 2], ['printer_label', 1], ['cash_drawer', 2]],
    },
    startPage: 'sales',
    seatLabel: 'Bàn',
    kitchen: false,
    itemLabel: 'sản phẩm',
    catalogLabel: 'Sản phẩm',
    cupLabels: false,
    qrOrder: false,
    barcode: true,
    warranty: false,
    bookingExample: 'Giữ size M, khách qua thử đồ',
  },
  other: {
    label: 'Khác',
    emoji: '🏪',
    examples: 'Loại hình khác',
    vertical: 'retail',
    plans: { small: 'retail_basic', medium: 'retail_pro', large: 'retail_pro' },
    devices: {
      small: [['printer_k80', 1]],
      medium: [['printer_k80', 1], ['cash_drawer', 1]],
      large: [['pos_pc', 1], ['printer_k80', 1], ['scanner', 1], ['cash_drawer', 1]],
    },
    startPage: 'sales',
    seatLabel: 'Bàn',
    kitchen: true,
    // License cũ chưa có loại hình cũng rơi vào đây → giữ đủ tính năng như trước
    itemLabel: 'sản phẩm',
    catalogLabel: 'Sản phẩm',
    cupLabels: true,
    qrOrder: true,
    barcode: true,
    warranty: true,
    bookingExample: 'Ghi chú cho lịch hẹn',
  },
};

export const SHOP_TYPE_KEYS = Object.keys(SHOP_TYPES) as ShopType[];
export const SHOP_SCALE_KEYS = Object.keys(SHOP_SCALES) as ShopScale[];

/** Loại hình lạ / license cũ chưa có → 'other'. */
export function shopTypePreset(t: string | null | undefined): ShopTypePreset {
  return SHOP_TYPES[(t ?? 'other') as ShopType] ?? SHOP_TYPES.other;
}

/** "dịch vụ" → "Dịch vụ" (tiêu đề cột, nút). */
export function ucFirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Tính năng gói có nhưng không hợp loại hình thì coi như tắt — vd nail / spa dùng gói F&B vẫn không có bếp, không gọi món QR. */
export function shopTypeAllows(t: string | null | undefined, feature: string): boolean {
  const p = shopTypePreset(t);
  if (feature === 'kitchenPrint' || feature === 'kds') return p.kitchen;
  if (feature === 'qrOrder') return p.qrOrder;
  return true;
}

// ---------- Báo giá khởi đầu (gói + thiết bị) ----------

export interface QuoteItem {
  /** device_models.id — null khi danh mục chưa có mẫu máy loại này. */
  modelId: string | null;
  type: DeviceKind;
  name: string;
  qty: number;
  unitPrice: number;
}

export interface HardwareQuote {
  cycle: BillingCycle;
  items: QuoteItem[];
}

/** Mẫu máy tối thiểu để báo giá (device_models). */
export interface QuoteModel {
  id: string;
  type: DeviceKind;
  brand: string;
  model: string;
  salePrice: number;
  isActive: boolean;
  /** Số máy còn trong kho — có thì ưu tiên mẫu còn hàng. */
  inStock?: number;
}

export const quoteModelName = (m: Pick<QuoteModel, 'brand' | 'model'>) => `${m.brand} ${m.model}`.trim();

/** Mẫu máy mặc định cho một loại: mẫu đang bán, ưu tiên còn hàng trong kho, rồi rẻ nhất. */
export function defaultModel<M extends QuoteModel>(models: M[], type: DeviceKind): M | undefined {
  const outOfStock = (m: M) => (m.inStock === 0 ? 1 : 0);
  return models
    .filter((m) => m.isActive && m.type === type)
    .sort((a, b) => outOfStock(a) - outOfStock(b) || a.salePrice - b.salePrice)[0];
}

/** Gợi ý cấu hình theo loại hình + quy mô: mã gói + danh sách thiết bị lấy giá từ danh mục mẫu máy. */
export function suggestSetup(
  shopType: ShopType,
  scale: ShopScale,
  models: QuoteModel[],
  typeLabel: Record<DeviceKind, string>,
): { planCode: string; items: QuoteItem[] } {
  const p = SHOP_TYPES[shopType];
  const kit = p.devices[scale];
  // Có máy in bill → kèm giấy in nhiệt (10 cuộn mỗi máy) để shop dùng được ngay
  const printers = kit.find(([t]) => t === 'printer_k80')?.[1] ?? 0;
  const withPaper: Kit = printers ? [...kit, ['paper', printers * 10]] : kit;
  return {
    planCode: p.plans[scale],
    items: withPaper.map(([type, qty]) => {
      const m = defaultModel(models, type);
      return m
        ? { modelId: m.id, type, name: quoteModelName(m), qty, unitPrice: m.salePrice }
        : { modelId: null, type, name: typeLabel[type], qty, unitPrice: 0 };
    }),
  };
}

export const quoteHardwareTotal = (items: QuoteItem[]) => items.reduce((s, i) => s + i.qty * i.unitPrice, 0);

// ---------- Máy nhập kho theo số lượng (chưa có serial) ----------

/** Mã tạm cấp cho máy nhập theo số lượng — đổi sang serial thật khi lắp / bán (PATCH /admin/devices/:id/serial). */
export const TEMP_SERIAL_PREFIX = 'KSN-';
export const isTempSerial = (serial: string) => serial.startsWith(TEMP_SERIAL_PREFIX);
