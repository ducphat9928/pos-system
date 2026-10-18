/**
 * pnpm db:seed-demo-shop [nail] — cửa hàng MẪU để chạy thử app (Docker: node dist/db/seed-demo-shop.js [nail]):
 * - mặc định: shop tạp hoá mã DEMO + tài khoản chủ shop demo@mohang.test (in mật khẩu ra màn hình)
 * - `nail`: tiệm nail mã DEMONAIL (gói fnb_pro) + nail@mohang.test, có dịch vụ và sơ đồ ghế
 * - danh mục, ~20 mặt hàng / dịch vụ, vài khách quen, ~30 đơn đã bán trong 7 ngày qua — ghi vào sync_records
 *   như máy POS đẩy lên, nên đăng nhập app (desktop / điện thoại) là dữ liệu tự kéo về máy.
 * Chạy lại: giữ nguyên dữ liệu, chỉ đặt mật khẩu mới cho tài khoản chủ shop (DEMO_PASSWORD=... để tự chọn mật khẩu).
 * Chỉ dùng thử / demo — không chạy trên máy chủ có khách thật trừ khi muốn có shop DEMO.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword, tempPassword } from '../auth/password.js';
import { ensureTrialSubscription } from '../license/service.js';
import { pool, withAdmin, type Db } from './pool.js';

const DEVICE_ID = 'demo-seed';
const TERMINAL = '99'; // số máy riêng cho mã đơn mẫu, không trùng máy thật

type Row = Record<string, unknown>;

// Số ngẫu nhiên cố định theo hạt giống → chạy trên máy nào cũng ra cùng bộ dữ liệu
let seed = 20261017;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]!;
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

// [danh mục, tên, đơn vị, giá vốn, giá bán, tồn đầu] — tồn đầu null = dịch vụ (không trừ kho)
type ProductSeed = [number, string, string, number, number, number | null];

interface Profile {
  code: string;
  email: string;
  shopName: string;
  ownerName: string;
  shopType: string;
  planCode: string;
  skuPrefix: string;
  categories: string[];
  products: ProductSeed[];
  /** Chỗ ngồi trên sơ đồ (ghế / bàn) — rỗng = không có sơ đồ. */
  seats: string[];
}

const GROCERY: Profile = {
  code: 'DEMO',
  email: 'demo@mohang.test',
  shopName: 'Tạp hoá Demo',
  ownerName: 'Chủ shop Demo',
  shopType: 'grocery',
  planCode: 'retail_pro',
  skuPrefix: 'DEMO',
  categories: ['Đồ uống', 'Bánh kẹo', 'Mì & đồ khô', 'Sữa', 'Hoá mỹ phẩm'],
  products: [
  [0, 'Nước suối Aquafina 500ml', 'chai', 3_500, 6_000, 120],
  [0, 'Coca-Cola lon 330ml', 'lon', 7_000, 10_000, 96],
  [0, 'Trà xanh Không Độ 455ml', 'chai', 6_500, 10_000, 72],
  [0, 'Red Bull lon 250ml', 'lon', 9_000, 13_000, 48],
  [0, 'Cà phê G7 hộp 21 gói', 'hộp', 42_000, 55_000, 20],
  [1, 'Bánh Oreo 133g', 'gói', 14_000, 20_000, 40],
  [1, 'Kẹo Alpenliebe gói 120g', 'gói', 16_000, 23_000, 30],
  [1, 'Snack Oishi tôm cay 40g', 'gói', 4_000, 6_000, 80],
  [1, 'Bánh ChocoPie hộp 12 cái', 'hộp', 45_000, 58_000, 15],
  [2, 'Mì Hảo Hảo tôm chua cay', 'gói', 3_600, 5_000, 200],
  [2, 'Mì Omachi sườn hầm', 'gói', 7_000, 9_500, 90],
  [2, 'Gạo ST25 túi 5kg', 'túi', 145_000, 180_000, 12],
  [2, 'Nước mắm Nam Ngư 500ml', 'chai', 28_000, 36_000, 24],
  [2, 'Dầu ăn Tường An 1L', 'chai', 46_000, 56_000, 18],
  [3, 'Sữa tươi Vinamilk 180ml (lốc 4)', 'lốc', 26_000, 32_000, 36],
  [3, 'Sữa chua Vinamilk (lốc 4)', 'lốc', 22_000, 28_000, 30],
  [3, 'Sữa đặc Ông Thọ 380g', 'lon', 22_000, 28_000, 24],
  [4, 'Dầu gội Clear 340g', 'chai', 82_000, 105_000, 10],
  [4, 'Kem đánh răng P/S 230g', 'tuýp', 28_000, 36_000, 20],
  [4, 'Nước rửa chén Sunlight 750g', 'chai', 25_000, 32_000, 16],
  ],
  seats: [],
};

const NAIL: Profile = {
  code: 'DEMONAIL',
  email: 'nail@mohang.test',
  shopName: 'Nail Demo',
  ownerName: 'Chủ tiệm Nail Demo',
  shopType: 'beauty',
  planCode: 'fnb_pro',
  skuPrefix: 'NAIL',
  categories: ['Làm móng tay', 'Làm móng chân', 'Nối & đắp móng', 'Chăm sóc'],
  products: [
    [0, 'Cắt da, sửa móng tay', 'lần', 10_000, 50_000, null],
    [0, 'Sơn thường móng tay', 'lần', 15_000, 80_000, null],
    [0, 'Sơn gel móng tay', 'lần', 30_000, 150_000, null],
    [0, 'Sơn gel mắt mèo', 'lần', 40_000, 200_000, null],
    [0, 'Phá gel cũ', 'lần', 5_000, 30_000, null],
    [1, 'Cắt da, sửa móng chân', 'lần', 10_000, 60_000, null],
    [1, 'Sơn gel móng chân', 'lần', 30_000, 150_000, null],
    [1, 'Ngâm chân thảo dược', 'lần', 20_000, 100_000, null],
    [2, 'Úp móng giả', 'bộ', 40_000, 200_000, null],
    [2, 'Đắp bột', 'bộ', 80_000, 350_000, null],
    [2, 'Đắp gel', 'bộ', 90_000, 400_000, null],
    [2, 'Vẽ / đính đá (mỗi ngón)', 'ngón', 5_000, 20_000, null],
    [3, 'Massage tay 15 phút', 'lần', 10_000, 80_000, null],
    [3, 'Chà gót chân', 'lần', 15_000, 100_000, null],
    [3, 'Dưỡng paraffin', 'lần', 25_000, 120_000, null],
    [3, 'Dầu dưỡng móng 15ml', 'chai', 45_000, 85_000, 20],
    [3, 'Kem dưỡng da tay 50ml', 'tuýp', 35_000, 69_000, 24],
    [3, 'Bộ dũa móng mini', 'bộ', 15_000, 35_000, 30],
    [3, 'Sơn móng OPI 15ml', 'chai', 120_000, 180_000, 12],
    [3, 'Nước rửa móng 100ml', 'chai', 12_000, 25_000, 30],
  ],
  seats: ['Ghế 1', 'Ghế 2', 'Ghế 3', 'Ghế 4', 'Ghế chân 1', 'Ghế chân 2'],
};

const PROFILES: Record<string, Profile> = { grocery: GROCERY, nail: NAIL };
const profileArg = process.argv[2] ?? 'grocery';
const P = PROFILES[profileArg];
if (!P) throw new Error(`Không có mẫu "${profileArg}" — dùng: ${Object.keys(PROFILES).join(', ')}`);

const CUSTOMERS: [string, string][] = [
  ['Chị Lan', '0901000001'],
  ['Anh Minh', '0901000002'],
  ['Cô Hoa', '0901000003'],
  ['Anh Tuấn', '0901000004'],
  ['Chị Thảo', '0901000005'],
];

function meta(at: Date): { id: string; created_at: string; updated_at: string; deleted_at: null; version: number; device_id: string } {
  const iso = at.toISOString();
  return { id: randomUUID(), created_at: iso, updated_at: iso, deleted_at: null, version: 1, device_id: DEVICE_ID };
}

async function put(db: Db, tenantId: string, entity: string, data: Row): Promise<void> {
  await db.query(
    `INSERT INTO sync_records (tenant_id, entity, id, data, updated_at, version, device_id)
     VALUES ($1, $2, $3, $4, $5, 1, $6) ON CONFLICT DO NOTHING`,
    [tenantId, entity, data['id'], JSON.stringify(data), data['updated_at'], DEVICE_ID],
  );
}

/** Danh mục, hàng, khách, chỗ ngồi, đơn đã bán — chỉ tạo khi shop mẫu chưa có dữ liệu. */
async function seedShopData(db: Db, tenantId: string): Promise<{ products: number; orders: number; revenue: number }> {
  const now = new Date();
  const start = new Date(now.getTime() - 10 * 86_400_000);

  const staff = { ...meta(start), name: 'Thu ngân Demo', username: 'thungan-demo', role: 'cashier', is_active: 1 };
  await put(db, tenantId, 'staff', staff);

  const categories: Row[] = [];
  for (const [i, name] of P.categories.entries()) {
    const c = { ...meta(start), name, parent_id: null, sort_order: i };
    categories.push(c);
    await put(db, tenantId, 'categories', c);
  }

  const products: (Row & { stock: number; service: boolean })[] = [];
  for (const [i, [cat, name, unit, cost, sale, initial]] of P.products.entries()) {
    const service = initial === null;
    const stock = initial ?? 0;
    const p = {
      ...meta(start),
      sku: `${P.skuPrefix}${String(i + 1).padStart(3, '0')}`,
      barcode: service ? null : `893${String(9000000000 + i).padStart(10, '0')}`,
      name,
      category_id: categories[cat]!['id'],
      brand: null,
      unit,
      cost_price: cost,
      sale_price: sale,
      tracking_mode: 'quantity',
      warranty_months: 0,
      stock_qty: stock,
      min_stock_qty: service ? 0 : Math.max(3, Math.round(stock / 10)),
      is_active: 1,
      is_service: service ? 1 : 0,
      pinned: service && i < 6 ? 1 : 0,
      specs: '{}',
    };
    products.push({ ...p, stock, service });
    await put(db, tenantId, 'products', p);
    if (service) continue;
    // Tồn kho tính lại từ phiếu kho khi máy POS áp dữ liệu → phiếu nhập đầu kỳ
    await put(db, tenantId, 'stock_movements', {
      ...meta(start),
      product_id: p.id,
      serial_id: null,
      type: 'purchase',
      qty_change: stock,
      unit_cost: cost,
      ref_id: null,
      note: 'Nhập hàng đầu kỳ (dữ liệu mẫu)',
    });
  }

  const customers: Row[] = [];
  for (const [name, phone] of CUSTOMERS) {
    const c = { ...meta(start), name, phone, email: null, address: null, note: 'Khách mẫu' };
    customers.push(c);
    await put(db, tenantId, 'customers', c);
  }

  for (const [i, name] of P.seats.entries()) {
    await put(db, tenantId, 'dining_tables', { ...meta(start), name, area: null, sort_order: i });
  }

  // ~30 đơn trong 7 ngày gần nhất, giờ mở cửa 7h–21h (giờ Việt Nam), không vượt quá hiện tại
  const seqByDay = new Map<string, number>();
  let orders = 0;
  let revenue = 0;
  for (let n = 0; n < 32; n++) {
    const dayAgo = int(0, 6);
    const vn = new Date(now.getTime() + 7 * 3_600_000 - dayAgo * 86_400_000);
    vn.setUTCHours(int(7, 20), int(0, 59), int(0, 59), 0);
    const at = new Date(vn.getTime() - 7 * 3_600_000);
    if (at > now) continue;

    const day = vn.toISOString().slice(2, 10).replace(/-/g, '');
    const seq = (seqByDay.get(day) ?? 0) + 1;
    seqByDay.set(day, seq);

    const order = { ...meta(at) };
    const lines = Array.from({ length: int(1, 4) }, () => pick(products)).filter((p, i, xs) => xs.indexOf(p) === i);
    const items = lines.map((p) => {
      const qty = p.service ? 1 : int(1, p.stock > 50 ? 5 : 2);
      p.stock -= qty;
      return { p, qty, total: qty * Number(p.sale_price) };
    });
    const total = items.reduce((s, x) => s + x.total, 0);
    const method = rand() < 0.6 ? 'cash' : 'vietqr';
    const iso = at.toISOString();

    await put(db, tenantId, 'orders', {
      ...order,
      code: `HD${day}${TERMINAL}${String(seq).padStart(4, '0')}`,
      customer_id: rand() < 0.35 ? pick(customers)['id'] : null,
      staff_id: staff.id,
      status: 'paid',
      subtotal: total,
      discount: 0,
      total,
      paid_amount: total,
      note: null,
      paid_at: iso,
    });
    for (const { p, qty, total: lineTotal } of items) {
      await put(db, tenantId, 'order_items', {
        ...meta(at),
        order_id: order.id,
        product_id: p.id,
        product_name: p.name,
        serial_id: null,
        qty,
        unit_price: p.sale_price,
        discount: 0,
        line_total: lineTotal,
        warranty_months: 0,
      });
      if (p.service) continue;
      await put(db, tenantId, 'stock_movements', {
        ...meta(at),
        product_id: p.id,
        serial_id: null,
        type: 'sale',
        qty_change: -qty,
        unit_cost: p.cost_price,
        ref_id: order.id,
        note: null,
      });
    }
    await put(db, tenantId, 'payments', {
      ...meta(at),
      order_id: order.id,
      method,
      amount: total,
      status: 'confirmed',
      bank_txn_id: null,
      confirmed_at: iso,
    });
    orders++;
    revenue += total;
  }
  return { products: products.length, orders, revenue };
}

// DEMO_PASSWORD (tuỳ chọn): đặt sẵn mật khẩu thay vì sinh ngẫu nhiên
const password = process.env['DEMO_PASSWORD'] || tempPassword();
if (password.length < 8) throw new Error('DEMO_PASSWORD cần ít nhất 8 ký tự');
const out = await withAdmin(async (db) => {
  let tenant = (await db.query<{ id: string }>('SELECT id FROM tenants WHERE code = $1', [P.code])).rows[0];
  if (!tenant) {
    tenant = (
      await db.query<{ id: string }>(
        `INSERT INTO tenants (code, name, owner_name, phone, email, address, province, note, shop_type, shop_scale, preferred_plan_id)
         VALUES ($1, $3, $4, '0900000000', $2, '1 Đường Mẫu, Quận 1', 'TP. Hồ Chí Minh',
                 'Cửa hàng MẪU để chạy thử (pnpm db:seed-demo-shop)', $5, 'small', (SELECT id FROM plans WHERE code = $6))
         RETURNING id`,
        [P.code, P.email, P.shopName, P.ownerName, P.shopType, P.planCode],
      )
    ).rows[0]!;
  } else {
    // Shop mẫu đã có (vd tạo trước khi có loại hình / gói đúng): chạy lại thì sửa loại hình + gói dùng thử cho khớp mẫu
    await db.query('UPDATE tenants SET shop_type = $2, preferred_plan_id = (SELECT id FROM plans WHERE code = $3) WHERE id = $1', [tenant.id, P.shopType, P.planCode]);
    await db.query(
      "UPDATE subscriptions SET plan_id = (SELECT id FROM plans WHERE code = $2) WHERE tenant_id = $1 AND status = 'trial' AND EXISTS (SELECT 1 FROM plans WHERE code = $2)",
      [tenant.id, P.planCode],
    );
  }
  await ensureTrialSubscription(db, tenant.id);

  const hash = await hashPassword(password);
  await db.query(
    `INSERT INTO tenant_users (tenant_id, email, name, phone, password_hash, must_change_password)
     VALUES ($1, $2, $4, '0900000000', $3, false)
     ON CONFLICT ((lower(email))) DO UPDATE SET password_hash = excluded.password_hash, must_change_password = false, is_active = true`,
    [tenant.id, P.email, hash, P.ownerName],
  );

  const has = await db.query("SELECT 1 FROM sync_records WHERE tenant_id = $1 AND entity = 'products' LIMIT 1", [tenant.id]);
  const data = has.rowCount ? null : await seedShopData(db, tenant.id);
  return { data };
});
await pool.end();

console.log(
  out.data
    ? `✓ Shop ${P.code}: ${out.data.products} mặt hàng, ${out.data.orders} đơn, doanh thu ${out.data.revenue.toLocaleString('vi-VN')}đ`
    : `· Shop ${P.code} đã có dữ liệu — giữ nguyên`,
);
console.log(`✓ Tài khoản chủ shop: ${P.email} / ${password}`);
