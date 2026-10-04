/**
 * Admin: theo dõi dung lượng máy chủ — biết trước để nâng ổ đĩa, không bị đầy bất ngờ.
 * - GET /admin/storage            database, bảng đồng bộ, ảnh tải lên, ổ đĩa còn trống, top shop dùng nhiều dữ liệu
 * - GET /admin/storage?refresh=1  tính lại ngay (bình thường dùng kết quả đã tính trong 30 phút — top shop phải quét cả bảng)
 * Ổ đĩa đo tại thư mục UPLOADS_DIR (cùng ổ với dữ liệu khi chạy Docker trên một VPS).
 */
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { Router } from 'express';
import { withAdmin } from '../db/pool.js';
import { requireAdmin } from '../http/auth.js';
import { route } from '../http/errors.js';
import { uploadsDir } from './device-photos.js';

export const storageRouter = Router();
storageRouter.use(requireAdmin('super_admin'));

/** Ổ đĩa còn dưới mức này → cảnh báo trên trang Tổng quan. */
export const DISK_WARN_FREE_RATIO = 0.15;
const CACHE_MS = 30 * 60_000;

export interface StorageReport {
  computedAt: string;
  database: { bytes: number; syncBytes: number; syncRows: number; archiveBytes: number };
  uploads: { bytes: number; files: number };
  disk: { totalBytes: number; freeBytes: number } | null;
  topTenants: { tenantId: string; code: string; name: string; rows: number; bytes: number }[];
  warnings: string[];
}

let cache: StorageReport | null = null;

async function dirSize(dir: string): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return { bytes, files };
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      const s = await dirSize(p);
      bytes += s.bytes;
      files += s.files;
    } else if (e.isFile()) {
      bytes += (await stat(p)).size;
      files++;
    }
  }
  return { bytes, files };
}

async function compute(): Promise<StorageReport> {
  const db = await withAdmin(async (c) => {
    // Quét cả bảng đồng bộ — giới hạn thời gian để không giữ kết nối quá lâu khi bảng rất lớn
    await c.query("SET LOCAL statement_timeout = '30s'");
    const sizes = await c.query<{ db: number; sync: number; rows: number; archive: number }>(
      `SELECT pg_database_size(current_database())::bigint AS db,
              pg_total_relation_size('sync_records')::bigint AS sync,
              GREATEST((SELECT reltuples FROM pg_class WHERE relname = 'sync_records'), 0)::bigint AS rows,
              pg_total_relation_size('tenant_archives')::bigint AS archive`,
    );
    const top = await c.query<{ tenantId: string; code: string; name: string; rows: number; bytes: number }>(
      `SELECT s.tenant_id AS "tenantId", t.code, t.name, s.rows, s.bytes
       FROM (SELECT tenant_id, count(*)::bigint AS rows, sum(pg_column_size(data))::bigint AS bytes
             FROM sync_records GROUP BY tenant_id ORDER BY bytes DESC LIMIT 10) s
       JOIN tenants t ON t.id = s.tenant_id
       ORDER BY s.bytes DESC`,
    );
    return { sizes: sizes.rows[0]!, top: top.rows };
  });
  const dir = uploadsDir();
  const uploads = await dirSize(dir);
  let disk: StorageReport['disk'] = null;
  // Thư mục ảnh chưa tạo (chưa ai tải ảnh) → đo ổ đĩa tại thư mục chạy backend (cùng ổ)
  for (const p of [dir, process.cwd()]) {
    try {
      const st = await statfs(p);
      disk = { totalBytes: st.blocks * st.bsize, freeBytes: st.bavail * st.bsize };
      break;
    } catch {
      disk = null; // hệ thống không hỗ trợ
    }
  }
  const warnings: string[] = [];
  if (disk && disk.totalBytes > 0 && disk.freeBytes / disk.totalBytes < DISK_WARN_FREE_RATIO) {
    warnings.push(`Ổ đĩa máy chủ chỉ còn ${Math.round((disk.freeBytes / disk.totalBytes) * 100)}% trống — nâng dung lượng VPS hoặc dọn sao lưu cũ.`);
  }
  return {
    computedAt: new Date().toISOString(),
    database: { bytes: db.sizes.db, syncBytes: db.sizes.sync, syncRows: db.sizes.rows, archiveBytes: db.sizes.archive },
    uploads,
    disk,
    topTenants: db.top,
    warnings,
  };
}

/** Dùng chung cho trang Tổng quan (cảnh báo ổ đĩa) — luôn trả kết quả đã cache nếu còn mới. */
export async function storageReport(force = false): Promise<StorageReport> {
  if (!force && cache && Date.now() - Date.parse(cache.computedAt) < CACHE_MS) return cache;
  cache = await compute();
  return cache;
}

storageRouter.get(
  '/',
  route(async (req, res) => {
    res.json(await storageReport(req.query['refresh'] === '1'));
  }),
);
