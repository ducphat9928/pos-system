/**
 * pnpm db:seed-demo-catalog — dữ liệu MẪU cho danh mục thiết bị & vật tư (ảnh minh hoạ trong apps/backend/demo/device-models).
 * Chạy lại an toàn (mặt hàng đã có thì bỏ qua). Máy mẫu có serial bắt đầu bằng DEMO-.
 * pnpm db:seed-demo-catalog --xoa  → gỡ mặt hàng mẫu chưa bán cho shop nào.
 * Chỉ dùng thử / demo — giá tham khảo, không phải bảng giá thật.
 */
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelImageDir } from '../modules/supplies.js';
import { pool, superuserClient, withAdmin } from './pool.js';

const IMAGES = fileURLToPath(new URL('../../demo/device-models/', import.meta.url));

interface Item {
  type: string;
  brand: string;
  model: string;
  cost: number;
  sale: number;
  warranty: number;
  image: string;
  description: string;
  /** Máy: số serial nhập kho; vật tư: số lượng tồn */
  stock: number;
  unit?: string;
  active?: boolean;
}

const DEVICES: Item[] = [
  { type: 'printer_k80', brand: 'Xprinter', model: 'XP-K200L USB', cost: 850_000, sale: 1_250_000, warranty: 12, image: 'printer_k80', stock: 5, description: 'In bill 80mm, tự cắt giấy, cổng USB — cắm là in.' },
  { type: 'printer_k80', brand: 'Xprinter', model: 'XP-Q80C LAN + USB', cost: 1_150_000, sale: 1_650_000, warranty: 12, image: 'printer_k80_lan', stock: 3, description: 'In bếp / bar qua mạng LAN, tốc độ 230mm/s.' },
  { type: 'printer_label', brand: 'Xprinter', model: 'XP-365B', cost: 1_300_000, sale: 1_850_000, warranty: 12, image: 'printer_label', stock: 2, description: 'In tem mã vạch, tem giá 20–80mm, in nhiệt trực tiếp.' },
  { type: 'scanner', brand: 'Honeywell', model: 'Voyager 1250g', cost: 950_000, sale: 1_390_000, warranty: 12, image: 'scanner', stock: 4, description: 'Máy quét mã vạch 1D có dây, đọc nhanh mã mờ.' },
  { type: 'scanner', brand: 'Winson', model: 'WNI-6710 không dây', cost: 650_000, sale: 990_000, warranty: 12, image: 'scanner_wireless', stock: 3, description: 'Quét 1D/2D không dây 2.4G, đọc được mã QR trên điện thoại.' },
  { type: 'cash_drawer', brand: 'Gprinter', model: 'Két tiền EC-410 5 ngăn', cost: 420_000, sale: 690_000, warranty: 12, image: 'cash_drawer', stock: 4, description: '5 ngăn tiền giấy, 8 ngăn xu, mở tự động qua máy in (RJ11).' },
  { type: 'pos_pc', brand: 'Sunmi', model: 'T2 Lite 15.6"', cost: 6_200_000, sale: 7_900_000, warranty: 12, image: 'pos_pc', stock: 1, description: 'Máy POS cảm ứng Android 15.6", có thể gắn màn hình khách.' },
  { type: 'pos_pc', brand: 'iMin', model: 'D4-503 15.6"', cost: 5_400_000, sale: 6_900_000, warranty: 12, image: 'pos_pc', stock: 0, description: 'Máy POS cảm ứng 15.6", tản nhiệt không quạt.' },
  { type: 'pos_pc', brand: 'Sunmi', model: 'V2s cầm tay', cost: 2_900_000, sale: 3_900_000, warranty: 12, image: 'pos_handheld', stock: 2, description: 'Máy POS cầm tay có máy in 58mm, 4G + WiFi — bán tận bàn.' },
  { type: 'display', brand: 'Sunmi', model: 'Màn hình khách 10.1"', cost: 1_600_000, sale: 2_300_000, warranty: 12, image: 'display', stock: 1, description: 'Hiện món, tổng tiền và mã VietQR cho khách xem.' },
  { type: 'iot', brand: 'Mở Hàng', model: 'Hộp QR + loa báo tiền', cost: 380_000, sale: 590_000, warranty: 12, image: 'iot', stock: 6, description: 'Hiện VietQR theo đơn, đọc “Đã nhận … đồng” khi tiền về.' },
];

const SUPPLIES: Item[] = [
  { type: 'paper', brand: 'Hanel', model: 'Giấy in nhiệt K80 Ø45mm', cost: 9_000, sale: 15_000, warranty: 0, image: 'paper', stock: 240, unit: 'cuộn', description: 'Khổ 80mm, lõi nhựa, in rõ nét — dùng cho máy in bill K80.' },
  { type: 'paper', brand: 'Hanel', model: 'Giấy in nhiệt K57 Ø38mm', cost: 5_500, sale: 9_000, warranty: 0, image: 'paper57', stock: 120, unit: 'cuộn', description: 'Khổ 57mm cho máy POS cầm tay, máy in mini.' },
  { type: 'paper', brand: 'Hanel', model: 'Thùng giấy K80 (50 cuộn)', cost: 420_000, sale: 650_000, warranty: 0, image: 'paper', stock: 8, unit: 'thùng', description: '50 cuộn K80 Ø45mm — giá sỉ cho quán đông khách.' },
  { type: 'label_paper', brand: 'Tomy', model: 'Giấy tem 35×22mm (2 tem/hàng)', cost: 38_000, sale: 65_000, warranty: 0, image: 'label_paper', stock: 30, unit: 'cuộn', description: 'Cuộn 2.000 tem, decal nhiệt dán sản phẩm / tem giá.' },
  { type: 'label_paper', brand: 'Tomy', model: 'Giấy tem 50×30mm', cost: 42_000, sale: 70_000, warranty: 0, image: 'label_paper', stock: 6, unit: 'cuộn', description: 'Cuộn 1.000 tem, tem trà sữa / tem vận chuyển nhỏ.' },
  { type: 'accessory', brand: 'Ugreen', model: 'Cáp USB máy in 1.5m', cost: 15_000, sale: 35_000, warranty: 6, image: 'cable', stock: 40, unit: 'sợi', description: 'Cáp USB-A sang USB-B cho máy in bill / máy in tem.' },
  { type: 'accessory', brand: 'Honeywell', model: 'Chân đế máy quét', cost: 60_000, sale: 120_000, warranty: 0, image: 'stand', stock: 0, unit: 'cái', description: 'Đặt máy quét đứng, quét rảnh tay.' },
  { type: 'accessory', brand: 'Ricoh', model: 'Ruy băng mực Wax 110mm', cost: 55_000, sale: 95_000, warranty: 0, image: 'ribbon', stock: 12, unit: 'cuộn', description: 'Dùng cho máy in tem truyền nhiệt (ngừng bán).', active: false },
];

async function seed() {
  await mkdir(modelImageDir(), { recursive: true });
  let added = 0;
  await withAdmin(async (db) => {
    for (const it of [...DEVICES, ...SUPPLIES]) {
      const supply = DEVICES.indexOf(it) === -1;
      const file = `${randomUUID()}.webp`;
      const r = await db.query<{ id: string }>(
        `INSERT INTO device_models (type, brand, model, cost_price, sale_price, warranty_months, is_active, tracking, unit, description, image, stock_qty)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (brand, model) DO NOTHING RETURNING id`,
        [it.type, it.brand, it.model, it.cost, it.sale, it.warranty, it.active ?? true, supply ? 'quantity' : 'serial', it.unit ?? 'cái', it.description, file, supply ? it.stock : 0],
      );
      const id = r.rows[0]?.id;
      if (!id) {
        console.log(`· ${it.brand} ${it.model} đã có — bỏ qua`);
        continue;
      }
      await copyFile(join(IMAGES, `${it.image}.webp`), join(modelImageDir(), file));
      if (supply && it.stock > 0) {
        await db.query("INSERT INTO supply_moves (model_id, kind, qty, unit_price, note) VALUES ($1, 'stock_in', $2, $3, 'Dữ liệu mẫu')", [id, it.stock, it.cost]);
      } else if (!supply) {
        for (let i = 0; i < it.stock; i++) {
          const serial = `DEMO-${it.model.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}-${String(i + 1).padStart(3, '0')}`;
          const d = await db.query<{ id: string }>(
            "INSERT INTO devices (model_id, serial, cost_price, note) VALUES ($1, $2, $3, 'Dữ liệu mẫu') ON CONFLICT (serial) DO NOTHING RETURNING id",
            [id, serial, it.cost],
          );
          if (d.rows[0]) await db.query("INSERT INTO device_events (device_id, type, note) VALUES ($1, 'stocked', 'Dữ liệu mẫu')", [d.rows[0].id]);
        }
      }
      added++;
      console.log(`✓ ${it.brand} ${it.model} · ${supply ? `${it.stock} ${it.unit}` : `${it.stock} máy`}`);
    }
  });
  console.log(`Xong — thêm ${added} mặt hàng mẫu.`);
}

/** Gỡ mặt hàng mẫu chưa bán cho shop nào (máy DEMO- còn trong kho, vật tư chưa xuất). Role app không có quyền xoá → tài khoản quản trị DB. */
async function remove() {
  const files: string[] = [];
  const db = superuserClient();
  await db.connect();
  try {
    for (const it of [...DEVICES, ...SUPPLIES]) {
      const m = (await db.query<{ id: string; image: string | null }>('SELECT id, image FROM device_models WHERE brand = $1 AND model = $2', [it.brand, it.model])).rows[0];
      if (!m) continue;
      const used = await db.query(
        `SELECT 1 FROM devices WHERE model_id = $1 AND (status <> 'in_stock' OR serial NOT LIKE 'DEMO-%')
         UNION ALL SELECT 1 FROM supply_moves WHERE model_id = $1 AND kind <> 'stock_in'`,
        [m.id],
      );
      if (used.rowCount) {
        console.log(`· Giữ ${it.brand} ${it.model} — đã bán / có máy thật`);
        continue;
      }
      await db.query('DELETE FROM device_events WHERE device_id IN (SELECT id FROM devices WHERE model_id = $1)', [m.id]);
      await db.query('DELETE FROM devices WHERE model_id = $1', [m.id]);
      await db.query('DELETE FROM supply_moves WHERE model_id = $1', [m.id]);
      await db.query('DELETE FROM device_models WHERE id = $1', [m.id]);
      if (m.image) files.push(m.image);
      console.log(`✓ Gỡ ${it.brand} ${it.model}`);
    }
  } finally {
    await db.end();
  }
  for (const f of files) await unlink(join(modelImageDir(), f)).catch(() => undefined);
}

await (process.argv.includes('--xoa') ? remove() : seed());
await pool.end();
