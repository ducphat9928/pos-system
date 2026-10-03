/**
 * Mô phỏng 2 máy POS + máy chủ đồng bộ để kiểm gộp dữ liệu trùng khoá (bước M).
 * Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { closeDatabase, getDb, openDatabase } from './db/database';
import { applyPulled, ENTITIES, mergeCount } from './sync-apply';

const dir = mkdtempSync(join(tmpdir(), 'pos-sync-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

type Row = Record<string, unknown>;

/** Máy chủ giả: giữ bản mới nhất theo (updated_at, version), kéo về theo seq, bỏ bản do chính máy đó đẩy. */
class FakeServer {
  private seq = 0;
  private rows = new Map<string, { entity: string; data: Row; seq: number; device: string }>();
  push(device: string, entity: string, rows: Row[]) {
    for (const data of rows) {
      const key = `${entity}/${data['id']}`;
      const cur = this.rows.get(key);
      const newer = !cur || String(data['updated_at']) > String(cur.data['updated_at']) || (data['updated_at'] === cur.data['updated_at'] && Number(data['version']) > Number(cur.data['version']));
      if (newer) this.rows.set(key, { entity, data: { ...data }, seq: ++this.seq, device });
    }
  }
  pull(device: string, after: number) {
    const list = [...this.rows.values()].filter((r) => r.seq > after && r.device !== device).sort((a, b) => a.seq - b.seq);
    return { rows: list.map(({ entity, data }) => ({ entity, data })), cursor: this.seq };
  }
}

class Machine {
  path: string;
  cursor = 0;
  deviceId = '';
  constructor(public name: string) {
    this.path = join(dir, `${name}-${randomUUID()}.sqlite`);
    this.use();
    this.deviceId = (getDb().prepare("SELECT value FROM settings WHERE key = 'device_id'").get() as { value: string }).value;
    this.insert('staff', { id: `staff-${name}`, name: 'Chủ', username: `owner-${name}`, role: 'owner', is_active: 1 }, '2026-01-01T00:00:00.000Z');
  }
  /** Chuyển "máy đang chạy" (database.ts giữ một kết nối toàn cục). */
  use() {
    openDatabase(this.path);
    return this;
  }
  insert(entity: string, data: Row, createdAt: string) {
    const row: Row = { created_at: createdAt, updated_at: createdAt, deleted_at: null, version: 1, device_id: this.deviceId, ...data };
    const cols = Object.keys(row);
    getDb()
      .prepare(`INSERT INTO ${entity} (${cols.join(', ')}, dirty) VALUES (${cols.map(() => '?').join(', ')}, 1)`)
      .run(...(cols.map((c) => row[c]) as (string | number | null)[]));
  }
  /** Một lượt đồng bộ: đẩy dirty rồi kéo về (giống src/main/sync.ts). */
  sync(server: FakeServer) {
    this.use();
    const db = getDb();
    for (const e of ENTITIES) {
      const rows = db.prepare(`SELECT * FROM ${e} WHERE dirty = 1`).all() as Row[];
      if (!rows.length) continue;
      server.push(this.deviceId, e, rows.map(({ dirty: _d, ...r }) => r));
      db.prepare(`UPDATE ${e} SET dirty = 0 WHERE dirty = 1`).run();
    }
    const res = server.pull(this.deviceId, this.cursor);
    const r = applyPulled(res.rows);
    this.cursor = res.cursor;
    return r;
  }
  q<T = Row>(sql: string, ...params: (string | number)[]): T[] {
    this.use();
    // node:sqlite trả object không prototype → chép sang object thường để so sánh deepEqual
    return (getDb().prepare(sql).all(...params) as Row[]).map((r) => ({ ...r })) as T[];
  }
  dirtyCount() {
    this.use();
    return ENTITIES.reduce((n, e) => n + (getDb().prepare(`SELECT COUNT(*) AS n FROM ${e} WHERE dirty = 1`).get() as { n: number }).n, 0);
  }
}

/** Đồng bộ qua lại tới khi cả hai máy hết dữ liệu chờ đẩy. */
function settle(server: FakeServer, a: Machine, b: Machine) {
  for (let i = 0; i < 6; i++) {
    b.sync(server);
    a.sync(server);
    if (a.dirtyCount() === 0 && b.dirtyCount() === 0) return i;
  }
  throw new Error('Hai máy không hội tụ sau 6 lượt đồng bộ');
}

const T1 = '2026-10-01T08:00:00.000Z';
const T2 = '2026-10-01T09:00:00.000Z';

function product(m: Machine, id: string, sku: string, at: string, extra: Row = {}) {
  m.use().insert('products', { id, sku, name: `RAM ${sku}`, tracking_mode: 'quantity', sale_price: 500000, ...extra }, at);
}
function stockIn(m: Machine, productId: string, qty: number, at: string, serialId: string | null = null) {
  m.use().insert('stock_movements', { id: randomUUID(), product_id: productId, serial_id: serialId, type: 'purchase', qty_change: qty }, at);
}

describe('Gộp dữ liệu trùng khoá khi đồng bộ', () => {
  let server: FakeServer;
  let a: Machine;
  let b: Machine;
  beforeEach(() => {
    server = new FakeServer();
    a = new Machine('A');
    b = new Machine('B');
  });

  test('cùng SKU tạo offline ở hai máy → còn 1 sản phẩm (bản tạo trước), tồn = tổng nhập hai máy', () => {
    product(a, 'pA', 'RAM-8G', T1);
    stockIn(a, 'pA', 5, T1);
    product(b, 'pB', 'RAM-8G', T2);
    stockIn(b, 'pB', 3, T2);

    settle(server, a, b);
    for (const m of [a, b]) {
      const live = m.q<{ id: string; stock_qty: number }>("SELECT id, stock_qty FROM products WHERE sku = 'RAM-8G' AND deleted_at IS NULL");
      assert.deepEqual(live, [{ id: 'pA', stock_qty: 8 }], `máy ${m.name}`);
      assert.equal(m.q("SELECT 1 FROM stock_movements WHERE product_id = 'pB'").length, 0, `máy ${m.name}: không còn phiếu kho trỏ bản bị gộp`);
    }
    assert.equal(b.use() && mergeCount(), 1);
  });

  test('máy tạo sau đồng bộ trước vẫn giữ bản tạo trước làm gốc', () => {
    product(a, 'pA', 'SSD-1T', T1);
    stockIn(a, 'pA', 2, T1);
    product(b, 'pB', 'SSD-1T', T2);
    stockIn(b, 'pB', 4, T2);
    // B lên mạng và đẩy trước, A kéo về sau
    b.sync(server);
    a.sync(server);
    settle(server, a, b);
    for (const m of [a, b]) {
      assert.deepEqual(m.q("SELECT id, stock_qty FROM products WHERE sku = 'SSD-1T' AND deleted_at IS NULL"), [{ id: 'pA', stock_qty: 6 }], `máy ${m.name}`);
    }
  });

  test('trùng mã vạch (khác SKU) cũng gộp', () => {
    product(a, 'pA', 'KB-01', T1, { barcode: '8930000000011' });
    product(b, 'pB', 'KB-01B', T2, { barcode: '8930000000011' });
    settle(server, a, b);
    for (const m of [a, b]) assert.deepEqual(m.q("SELECT id FROM products WHERE barcode = '8930000000011' AND deleted_at IS NULL"), [{ id: 'pA' }]);
  });

  test('khách trùng SĐT → đơn của máy kia trỏ về khách gốc', () => {
    a.use().insert('customers', { id: 'cA', name: 'Anh Minh', phone: '0901234567' }, T1);
    b.use().insert('customers', { id: 'cB', name: 'Minh', phone: '0901234567' }, T2);
    b.use().insert('orders', { id: 'oB', code: 'HD261001020001', customer_id: 'cB', staff_id: 'staff-B', status: 'paid', subtotal: 100, total: 100, paid_amount: 100 }, T2);
    settle(server, a, b);
    for (const m of [a, b]) {
      assert.deepEqual(m.q("SELECT id FROM customers WHERE phone = '0901234567' AND deleted_at IS NULL"), [{ id: 'cA' }], `máy ${m.name}`);
      assert.deepEqual(m.q("SELECT customer_id FROM orders WHERE id = 'oB'"), [{ customer_id: 'cA' }], `máy ${m.name}`);
    }
  });

  test('gộp sản phẩm kéo theo gộp serial trùng; danh mục trùng tên gộp và sản phẩm trỏ về danh mục gốc', () => {
    a.use().insert('categories', { id: 'catA', name: 'RAM' }, T1);
    b.use().insert('categories', { id: 'catB', name: 'RAM' }, T2);
    product(a, 'pA', 'RAM-16G', T1, { tracking_mode: 'serial', category_id: 'catA' });
    product(b, 'pB', 'RAM-16G', T2, { tracking_mode: 'serial', category_id: 'catB' });
    a.use().insert('product_serials', { id: 'sA', product_id: 'pA', serial: 'SN001', status: 'in_stock', received_at: T1 }, T1);
    stockIn(a, 'pA', 1, T1, 'sA');
    b.use().insert('product_serials', { id: 'sB', product_id: 'pB', serial: 'SN001', status: 'in_stock', received_at: T2 }, T2);
    b.use().insert('product_serials', { id: 'sB2', product_id: 'pB', serial: 'SN002', status: 'in_stock', received_at: T2 }, T2);
    stockIn(b, 'pB', 1, T2, 'sB');
    stockIn(b, 'pB', 1, T2, 'sB2');

    settle(server, a, b);
    for (const m of [a, b]) {
      assert.deepEqual(m.q("SELECT id FROM categories WHERE name = 'RAM' AND deleted_at IS NULL"), [{ id: 'catA' }], `máy ${m.name}`);
      assert.deepEqual(m.q("SELECT category_id FROM products WHERE id = 'pA'"), [{ category_id: 'catA' }]);
      const serials = m.q<{ id: string; serial: string }>("SELECT id, serial FROM product_serials WHERE product_id = 'pA' AND deleted_at IS NULL ORDER BY serial");
      assert.deepEqual(serials, [{ id: 'sA', serial: 'SN001' }, { id: 'sB2', serial: 'SN002' }], `máy ${m.name}`);
      // Phiếu nhập serial trùng trỏ về serial gốc; tồn tính từ phiếu kho (3 phiếu nhập)
      assert.equal(m.q("SELECT 1 FROM stock_movements WHERE serial_id = 'sB'").length, 0);
      assert.deepEqual(m.q("SELECT stock_qty FROM products WHERE id = 'pA'"), [{ stock_qty: 3 }]);
    }
  });

  test('lô hàng trùng (cùng sản phẩm + số lô + hạn dùng) ở hai máy → một lô, tồn lô cộng dồn', () => {
    product(a, 'pA', 'MILK', T1, { track_batches: 1 });
    product(b, 'pB', 'MILK', T2, { track_batches: 1 });
    a.use().insert('product_batches', { id: 'bA', product_id: 'pA', batch_no: 'L01', expiry_date: '2027-01-01', received_at: T1 }, T1);
    b.use().insert('product_batches', { id: 'bB', product_id: 'pB', batch_no: 'L01', expiry_date: '2027-01-01', received_at: T2 }, T2);
    a.use().insert('stock_movements', { id: randomUUID(), product_id: 'pA', batch_id: 'bA', type: 'purchase', qty_change: 6 }, T1);
    b.use().insert('stock_movements', { id: randomUUID(), product_id: 'pB', batch_id: 'bB', type: 'purchase', qty_change: 4 }, T2);
    settle(server, a, b);
    for (const m of [a, b]) {
      assert.deepEqual(m.q("SELECT id FROM product_batches WHERE deleted_at IS NULL"), [{ id: 'bA' }], `máy ${m.name}`);
      assert.deepEqual(m.q("SELECT SUM(qty_change) AS n FROM stock_movements WHERE batch_id = 'bA'"), [{ n: 10 }], `máy ${m.name}`);
    }
  });

  test('trùng mã đơn (không gộp được) → bỏ qua, đếm conflicts, không làm hỏng lượt đồng bộ', () => {
    a.use().insert('orders', { id: 'oA', code: 'HD2610010001', staff_id: 'staff-A', status: 'paid', subtotal: 1, total: 1, paid_amount: 1 }, T1);
    b.use().insert('orders', { id: 'oB', code: 'HD2610010001', staff_id: 'staff-B', status: 'paid', subtotal: 2, total: 2, paid_amount: 2 }, T2);
    product(b, 'pX', 'MOUSE', T2);
    b.sync(server);
    const r = a.sync(server);
    assert.equal(r.conflicts, 1);
    assert.equal(a.q("SELECT 1 FROM products WHERE id = 'pX'").length, 1, 'bản ghi khác vẫn được áp');
  });

  test('sửa bản đã bị gộp ở máy kia sau đó → vẫn giữ trạng thái đã gộp', () => {
    product(a, 'pA', 'PSU-650', T1);
    product(b, 'pB', 'PSU-650', T2);
    b.sync(server);
    a.sync(server); // A gộp pB → pA
    // B (chưa nhận kết quả gộp) sửa giá pB
    b.use();
    getDb().prepare("UPDATE products SET sale_price = 999, updated_at = '2026-12-31T00:00:00.000Z', version = version + 1, dirty = 1 WHERE id = 'pB'").run();
    settle(server, a, b);
    for (const m of [a, b]) assert.deepEqual(m.q("SELECT id FROM products WHERE sku = 'PSU-650' AND deleted_at IS NULL"), [{ id: 'pA' }], `máy ${m.name}`);
  });
});
