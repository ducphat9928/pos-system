/**
 * Vận hành máy POS (bước K4):
 * - Tự sao lưu file dữ liệu của cửa hàng đang mở mỗi ngày một bản vào %APPDATA%/<app>/backups (VACUUM INTO), giữ 7 bản mới nhất.
 * - Xuất log lỗi (src/main/logging.ts) ra một file .txt để gửi hỗ trợ.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { hostname, release } from 'node:os';
import { join } from 'node:path';
import { app, shell } from 'electron';
import type { AutoBackupStatus, ExportResult } from '@shared/ipc';
import { getDb, getDeviceId } from './db/database';
import { askSavePath, rememberExport, stamp } from './exporting';
import { getLicenseState } from './license';
import { readLogs } from './logging';
import { BRAND } from '@pos/shared-types';

const KEEP_BACKUPS = 7;
const FIRST_RUN_DELAY_MS = 60_000;
const CHECK_INTERVAL_MS = 60 * 60_000;
const FILE_RE = /^pos-(\d{8})\.sqlite$/;

let dir = '';
let lastError: string | null = null;

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function backups(): { name: string; path: string; at: Date; size: number }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => FILE_RE.test(n))
    .map((name) => {
      const path = join(dir, name);
      const st = statSync(path);
      return { name, path, at: st.mtime, size: st.size };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** Sao lưu bản của hôm nay (ghi đè nếu bấm "Sao lưu ngay" nhiều lần trong ngày), rồi xoá bản cũ quá 7. */
function runBackup(): void {
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `pos-${today()}.sqlite`);
  const tmp = `${target}.part`;
  rmSync(tmp, { force: true });
  try {
    getDb().prepare('VACUUM INTO ?').run(tmp);
    rmSync(target, { force: true });
    renameSync(tmp, target);
    lastError = null;
  } catch (err) {
    rmSync(tmp, { force: true });
    lastError = (err as Error).message;
    console.error('[backup] sao lưu tự động lỗi:', lastError);
    throw err;
  }
  for (const old of backups().slice(KEEP_BACKUPS)) rmSync(old.path, { force: true });
}

function backupIfDue(): void {
  if (backups().some((b) => b.name === `pos-${today()}.sqlite`)) return;
  try {
    runBackup();
  } catch {
    // đã ghi log + lastError; thử lại ở lượt sau
  }
}

export function getAutoBackupStatus(): AutoBackupStatus {
  const list = backups();
  return {
    dir,
    keep: KEEP_BACKUPS,
    count: list.length,
    lastAt: list[0]?.at.toISOString() ?? null,
    lastSize: list[0]?.size ?? null,
    lastError,
  };
}

export function backupNow(): AutoBackupStatus {
  runBackup();
  return getAutoBackupStatus();
}

export async function openBackupFolder(): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir);
  if (err) throw new Error(err);
}

export async function exportLogs(): Promise<ExportResult> {
  const path = await askSavePath(`pos-log-${stamp()}.txt`, [{ name: 'Văn bản', extensions: ['txt'] }]);
  if (!path) return { path: null };
  const lic = getLicenseState();
  const header = [
    `${BRAND.name} v${app.getVersion()} · Electron ${process.versions.electron}`,
    `Máy: ${hostname()} · ${process.platform} ${release()} · mã máy ${getDeviceId()}`,
    `Cửa hàng: ${lic.status === 'active' ? `${lic.claims.tenant.name} (${lic.claims.tenant.code}) · ${lic.phase}` : lic.status} · máy chủ ${lic.serverUrl}`,
    `Sao lưu tự động: ${JSON.stringify(getAutoBackupStatus())}`,
    `Xuất lúc: ${new Date().toISOString()}`,
    '-'.repeat(80),
  ].join('\n');
  writeFileSync(path, `${header}\n${readLogs()}`);
  rememberExport(path);
  return { path };
}

/** `backupDir`: thư mục sao lưu của cửa hàng đang mở (shop-db.ts). */
export function startAutoBackup(backupDir: string): void {
  dir = backupDir;
  setTimeout(backupIfDue, FIRST_RUN_DELAY_MS);
  // Kiểm mỗi giờ: app để chạy qua đêm vẫn có bản của ngày mới.
  setInterval(backupIfDue, CHECK_INTERVAL_MS);
}
