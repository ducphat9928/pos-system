import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, shell } from 'electron';
import { memberCodeOf } from '@shared/loyalty';
import ExcelJS from 'exceljs';
import type { ExportResult } from '@shared/ipc';
import { getDb } from './db/database';
import { getSettings } from './repos/settings';
import { BRAND, optionsLabel, parseItemOptions } from '@pos/shared-types';

/**
 * Xuất dữ liệu: luôn được phép kể cả khi hết hạn gói (dữ liệu là của shop — ADMIN_PLAN mục 11.1).
 * Chỉ đọc DB, không sửa gì.
 */

/** Chỉ cho mở thư mục của file chính app vừa xuất (không mở đường dẫn tuỳ ý từ renderer). */
const exportedPaths = new Set<string>();

const STATUS: Record<string, string> = {
  paid: 'Đã thanh toán',
  pending_payment: 'Chờ chuyển khoản',
  cancelled: 'Đã huỷ',
  draft: 'Nháp',
  refunded: 'Đã hoàn tiền',
};
const SERIAL_STATUS: Record<string, string> = {
  in_stock: 'Trong kho',
  sold: 'Đã bán',
  warranty: 'Đang bảo hành',
  returned: 'Khách trả',
  defective: 'Lỗi',
};
const MOVEMENT: Record<string, string> = {
  purchase: 'Nhập hàng',
  sale: 'Bán hàng',
  return: 'Trả về kho',
  adjustment: 'Điều chỉnh',
  warranty_out: 'Gửi bảo hành',
  warranty_in: 'Nhận bảo hành',
};
const METHOD: Record<string, string> = { cash: 'Tiền mặt', vietqr: 'Chuyển khoản', card: 'Thẻ', bank: 'Chuyển khoản' };

/** ISO UTC → Date mà Excel hiển thị đúng giờ máy (Excel không có múi giờ). */
function excelDate(iso: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
}

export function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function shopSlug(): string {
  const name = getSettings().shopName || 'POS';
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'POS'
  );
}

/**
 * Hộp thoại chọn nơi lưu. Biến môi trường POS_E2E_SAVE_DIR (chỉ dùng khi chạy kiểm thử tự động)
 * bỏ qua hộp thoại và lưu thẳng vào thư mục đó.
 */
export async function askSavePath(defaultName: string, filters: Electron.FileFilter[]): Promise<string | null> {
  const e2eDir = process.env['POS_E2E_SAVE_DIR'];
  if (e2eDir) return join(e2eDir, defaultName);
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const opts = { defaultPath: join(app.getPath('documents'), defaultName), filters };
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  return res.canceled || !res.filePath ? null : res.filePath;
}

type Col = { header: string; key: string; width: number; style?: Partial<ExcelJS.Style> };
const MONEY: Partial<ExcelJS.Style> = { numFmt: '#,##0' };
const DATETIME: Partial<ExcelJS.Style> = { numFmt: 'dd/mm/yyyy hh:mm' };

function addSheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: Record<string, unknown>[]): number {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.style }));
  ws.addRows(rows);
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  header.alignment = { vertical: 'middle' };
  header.height = 22;
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return rows.length;
}

const all = <T>(sql: string): T[] => getDb().prepare(sql).all() as unknown as T[];

export async function exportExcel(): Promise<ExportResult> {
  const path = await askSavePath(`${shopSlug()}-du-lieu-${stamp()}.xlsx`, [{ name: 'Excel', extensions: ['xlsx'] }]);
  if (!path) return { path: null };

  const wb = new ExcelJS.Workbook();
  wb.creator = BRAND.name;
  wb.created = new Date();
  const counts: Record<string, number> = {};

  counts['Sản phẩm'] = addSheet(
    wb,
    'Sản phẩm',
    [
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Mã vạch', key: 'barcode', width: 16 },
      { header: 'Tên sản phẩm', key: 'name', width: 40 },
      { header: 'Danh mục', key: 'category', width: 16 },
      { header: 'Thương hiệu', key: 'brand', width: 14 },
      { header: 'ĐVT', key: 'unit', width: 8 },
      { header: 'Giá nhập', key: 'cost_price', width: 14, style: MONEY },
      { header: 'Giá bán', key: 'sale_price', width: 14, style: MONEY },
      { header: 'Tồn kho', key: 'stock_qty', width: 10 },
      { header: 'Tồn tối thiểu', key: 'min_stock_qty', width: 12 },
      { header: 'Bảo hành (tháng)', key: 'warranty_months', width: 14 },
      { header: 'Quản lý theo', key: 'tracking', width: 14 },
      { header: 'Đang bán', key: 'active', width: 10 },
      { header: 'Thông số', key: 'specs', width: 40 },
    ],
    all<Record<string, unknown> & { specs: string; tracking_mode: string; is_active: number }>(
      `SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.deleted_at IS NULL ORDER BY p.name COLLATE NOCASE`,
    ).map((r) => ({
      ...r,
      tracking: r.tracking_mode === 'serial' ? 'Serial' : r['track_batches'] ? 'Lô / hạn dùng' : 'Số lượng',
      active: r.is_active ? 'Có' : 'Không',
      specs: Object.entries(JSON.parse(r.specs) as Record<string, string>)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; '),
    })),
  );

  // Chỉ thêm sheet khi shop có dùng quản lý lô
  const batchRows = all<Record<string, unknown>>(
    `SELECT p.sku, p.name, b.batch_no, b.expiry_date, b.cost_price, b.received_at,
            COALESCE((SELECT SUM(m.qty_change) FROM stock_movements m WHERE m.batch_id = b.id AND m.deleted_at IS NULL), 0) AS remaining
     FROM product_batches b JOIN products p ON p.id = b.product_id
     WHERE b.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.name COLLATE NOCASE, b.expiry_date`,
  );
  if (batchRows.length) {
    counts['Lô hàng'] = addSheet(
      wb,
      'Lô hàng',
      [
        { header: 'SKU', key: 'sku', width: 16 },
        { header: 'Tên sản phẩm', key: 'name', width: 40 },
        { header: 'Số lô', key: 'batch_no', width: 16 },
        { header: 'Hạn dùng', key: 'expiry', width: 12, style: { numFmt: 'dd/mm/yyyy' } },
        { header: 'Còn', key: 'remaining', width: 10 },
        { header: 'Giá vốn', key: 'cost_price', width: 14, style: MONEY },
        { header: 'Ngày nhập', key: 'received', width: 18, style: DATETIME },
      ],
      batchRows.map((r) => ({ ...r, expiry: new Date(`${String(r['expiry_date'])}T00:00:00`), received: excelDate(r['received_at'] as string) })),
    );
  }

  counts['Serial'] = addSheet(
    wb,
    'Serial',
    [
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Sản phẩm', key: 'product_name', width: 36 },
      { header: 'Serial / IMEI', key: 'serial', width: 22 },
      { header: 'Trạng thái', key: 'status', width: 14 },
      { header: 'Giá vốn', key: 'cost_price', width: 14, style: MONEY },
      { header: 'Ngày nhập', key: 'received_at', width: 17, style: DATETIME },
      { header: 'Mã đơn bán', key: 'order_code', width: 16 },
    ],
    all<Record<string, unknown> & { status: string; received_at: string }>(
      `SELECT s.serial, s.status, s.cost_price, s.received_at, p.sku, p.name AS product_name, o.code AS order_code
       FROM product_serials s JOIN products p ON p.id = s.product_id LEFT JOIN orders o ON o.id = s.order_id
       WHERE s.deleted_at IS NULL ORDER BY p.name, s.serial`,
    ).map((r) => ({ ...r, status: SERIAL_STATUS[r.status] ?? r.status, received_at: excelDate(r.received_at) })),
  );

  counts['Khách hàng'] = addSheet(
    wb,
    'Khách hàng',
    [
      { header: 'Tên khách', key: 'name', width: 26 },
      { header: 'SĐT', key: 'phone', width: 14 },
      { header: 'Mã thẻ', key: 'member_code', width: 15 },
      { header: 'Điểm', key: 'points', width: 10 },
      { header: 'Email', key: 'email', width: 24 },
      { header: 'Địa chỉ', key: 'address', width: 32 },
      { header: 'Ghi chú', key: 'note', width: 24 },
      { header: 'Số đơn đã mua', key: 'order_count', width: 14 },
      { header: 'Tổng tiền đã mua', key: 'total_spent', width: 16, style: MONEY },
      { header: 'Ngày tạo', key: 'created_at', width: 17, style: DATETIME },
    ],
    all<Record<string, unknown> & { created_at: string }>(
      `SELECT c.*,
         (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.deleted_at IS NULL) AS order_count,
         (SELECT COALESCE(SUM(total), 0) FROM orders o WHERE o.customer_id = c.id AND o.status = 'paid' AND o.deleted_at IS NULL) AS total_spent,
         (SELECT COALESCE(SUM(points), 0) FROM loyalty_points lp WHERE lp.customer_id = c.id AND lp.deleted_at IS NULL) AS points
       FROM customers c WHERE c.deleted_at IS NULL ORDER BY c.name COLLATE NOCASE`,
    ).map((r) => ({ ...r, member_code: memberCodeOf(r['id'] as string), created_at: excelDate(r.created_at) })),
  );

  counts['Đơn hàng'] = addSheet(
    wb,
    'Đơn hàng',
    [
      { header: 'Mã đơn', key: 'code', width: 16 },
      { header: 'Thời gian', key: 'created_at', width: 17, style: DATETIME },
      { header: 'Trạng thái', key: 'status', width: 17 },
      { header: 'Khách hàng', key: 'customer_name', width: 24 },
      { header: 'SĐT', key: 'customer_phone', width: 14 },
      { header: 'Thu ngân', key: 'staff_name', width: 16 },
      { header: 'Tạm tính', key: 'subtotal', width: 14, style: MONEY },
      { header: 'Giảm giá đơn', key: 'discount', width: 13, style: MONEY },
      { header: 'Tổng cộng', key: 'total', width: 14, style: MONEY },
      { header: 'Đã thu', key: 'paid_amount', width: 14, style: MONEY },
      { header: 'Thanh toán', key: 'method', width: 14 },
      { header: 'Thời gian thu', key: 'paid_at', width: 17, style: DATETIME },
      { header: 'Ghi chú', key: 'note', width: 28 },
    ],
    all<Record<string, unknown> & { status: string; method: string | null; created_at: string; paid_at: string | null }>(
      `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, s.name AS staff_name,
         (SELECT method FROM payments p WHERE p.order_id = o.id AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 1) AS method
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN staff s ON s.id = o.staff_id
       WHERE o.deleted_at IS NULL ORDER BY o.created_at DESC`,
    ).map((r) => ({
      ...r,
      status: STATUS[r.status] ?? r.status,
      method: r.method ? (METHOD[r.method] ?? r.method) : '',
      created_at: excelDate(r.created_at),
      paid_at: excelDate(r.paid_at),
    })),
  );

  counts['Chi tiết đơn'] = addSheet(
    wb,
    'Chi tiết đơn',
    [
      { header: 'Mã đơn', key: 'code', width: 16 },
      { header: 'Thời gian', key: 'created_at', width: 17, style: DATETIME },
      { header: 'Trạng thái đơn', key: 'status', width: 17 },
      { header: 'Sản phẩm', key: 'product_name', width: 36 },
      { header: 'Tuỳ chọn', key: 'options', width: 30 },
      { header: 'Serial', key: 'serial', width: 20 },
      { header: 'SL', key: 'qty', width: 6 },
      { header: 'Đơn giá', key: 'unit_price', width: 14, style: MONEY },
      { header: 'Giảm', key: 'discount', width: 12, style: MONEY },
      { header: 'Thành tiền', key: 'line_total', width: 14, style: MONEY },
      { header: 'Bảo hành (tháng)', key: 'warranty_months', width: 14 },
    ],
    all<Record<string, unknown> & { status: string; created_at: string }>(
      `SELECT o.code, o.created_at, o.status, i.product_name, i.options, s.serial, i.qty, i.unit_price, i.discount, i.line_total, i.warranty_months
       FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN product_serials s ON s.id = i.serial_id
       WHERE i.deleted_at IS NULL AND o.deleted_at IS NULL ORDER BY o.created_at DESC, i.rowid`,
    ).map((r) => ({ ...r, options: optionsLabel(parseItemOptions(r['options'] as string | null)), status: STATUS[r.status] ?? r.status, created_at: excelDate(r.created_at) })),
  );

  counts['Thu chi'] = addSheet(
    wb,
    'Thu chi',
    [
      { header: 'Thời gian', key: 'occurred_at', width: 17, style: DATETIME },
      { header: 'Loại', key: 'type', width: 8 },
      { header: 'Khoản mục', key: 'category', width: 22 },
      { header: 'Hình thức', key: 'method', width: 14 },
      { header: 'Số tiền', key: 'amount', width: 14, style: MONEY },
      { header: 'Ghi chú', key: 'note', width: 30 },
    ],
    all<Record<string, unknown> & { type: string; method: string; amount: number; occurred_at: string }>(
      `SELECT * FROM cash_entries WHERE deleted_at IS NULL AND status = 'approved' ORDER BY occurred_at DESC`,
    ).map((r) => ({
      ...r,
      type: r.type === 'income' ? 'Thu' : 'Chi',
      method: METHOD[r.method] ?? r.method,
      // Chi ghi số âm để cộng cột ra ngay chênh lệch.
      amount: r.type === 'income' ? r.amount : -r.amount,
      occurred_at: excelDate(r.occurred_at),
    })),
  );

  counts['Lịch sử kho'] = addSheet(
    wb,
    'Lịch sử kho',
    [
      { header: 'Thời gian', key: 'created_at', width: 17, style: DATETIME },
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Sản phẩm', key: 'product_name', width: 36 },
      { header: 'Loại', key: 'type', width: 14 },
      { header: 'Số lượng', key: 'qty_change', width: 10 },
      { header: 'Giá vốn', key: 'unit_cost', width: 14, style: MONEY },
      { header: 'Serial', key: 'serial', width: 20 },
      { header: 'Ghi chú', key: 'note', width: 26 },
    ],
    all<Record<string, unknown> & { type: string; created_at: string }>(
      `SELECT m.created_at, p.sku, p.name AS product_name, m.type, m.qty_change, m.unit_cost, s.serial, m.note
       FROM stock_movements m JOIN products p ON p.id = m.product_id LEFT JOIN product_serials s ON s.id = m.serial_id
       WHERE m.deleted_at IS NULL ORDER BY m.created_at DESC`,
    ).map((r) => ({ ...r, type: MOVEMENT[r.type] ?? r.type, created_at: excelDate(r.created_at) })),
  );

  await wb.xlsx.writeFile(path);
  exportedPaths.add(path);
  return { path, counts };
}

/** Bản sao nhất quán của DB đang mở (VACUUM INTO) — chép sang máy khác là dùng được ngay. */
export async function backupDatabase(): Promise<ExportResult> {
  const path = await askSavePath(`${shopSlug()}-sao-luu-${stamp()}.sqlite`, [{ name: 'SQLite', extensions: ['sqlite'] }]);
  if (!path) return { path: null };
  if (existsSync(path)) throw new Error('File đã tồn tại, hãy chọn tên khác');
  getDb().prepare('VACUUM INTO ?').run(path);
  exportedPaths.add(path);
  return { path };
}

/** Cho phép "Mở thư mục" với file module khác vừa xuất (vd log hỗ trợ). */
export function rememberExport(path: string): void {
  exportedPaths.add(path);
}

export async function showInFolder(path: string): Promise<void> {
  if (!exportedPaths.has(path)) throw new Error('Chỉ mở được thư mục của file vừa xuất');
  shell.showItemInFolder(path);
}
