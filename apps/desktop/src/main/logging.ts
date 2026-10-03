/**
 * Ghi log lỗi của main process ra file xoay vòng: %APPDATA%/<app>/logs/main.log (+ main.1.log … main.4.log, mỗi file ≤ 1 MB).
 * Bắt console.warn / console.error (code hiện có đã log lỗi theo kiểu này) và lỗi không bắt được.
 * Người dùng gửi cho hỗ trợ qua Cài đặt → "Xuất log gửi hỗ trợ" (src/main/ops.ts).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';
import { app } from 'electron';

const MAX_BYTES = 1024 * 1024;
const KEEP_FILES = 5;

let dir = '';

export function logDir(): string {
  return dir;
}

/** Các file log, cũ trước mới sau. */
export function logFiles(): string[] {
  const files: string[] = [];
  for (let i = KEEP_FILES - 1; i >= 1; i--) files.push(join(dir, `main.${i}.log`));
  files.push(join(dir, 'main.log'));
  return files.filter((f) => existsSync(f));
}

function rotate(): void {
  const current = join(dir, 'main.log');
  if (!existsSync(current) || statSync(current).size < MAX_BYTES) return;
  rmSync(join(dir, `main.${KEEP_FILES - 1}.log`), { force: true });
  for (let i = KEEP_FILES - 2; i >= 1; i--) {
    const f = join(dir, `main.${i}.log`);
    if (existsSync(f)) renameSync(f, join(dir, `main.${i + 1}.log`));
  }
  renameSync(current, join(dir, 'main.1.log'));
}

export function writeLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
  if (!dir) return;
  try {
    rotate();
    appendFileSync(join(dir, 'main.log'), `${new Date().toISOString()} ${level} ${message}\n`);
  } catch {
    // Không ghi được log (ổ đầy / bị khoá) thì bỏ qua — không được làm hỏng việc bán hàng.
  }
}

/** Gọi sớm nhất có thể trong main (sau khi đã đặt đường dẫn userData). */
export function initLogging(): void {
  dir = join(app.getPath('userData'), 'logs');
  mkdirSync(dir, { recursive: true });

  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      writeLog(level === 'warn' ? 'WARN' : 'ERROR', format(...args));
    };
  }

  // Lỗi không bắt được: ghi lại thay vì hộp thoại lỗi của Electron giữa giờ bán hàng.
  process.on('uncaughtException', (err) => console.error('[uncaught]', err));
  process.on('unhandledRejection', (reason) => console.error('[unhandled rejection]', reason));
  app.on('render-process-gone', (_e, _wc, details) => console.error('[renderer gone]', details.reason, details.exitCode));
  app.on('child-process-gone', (_e, details) => console.error('[child process gone]', details.type, details.reason));

  writeLog('INFO', `Mở app v${app.getVersion()} (${process.platform} ${process.getSystemVersion()})`);
}

/** Nội dung các file log, cũ trước mới sau. */
export function readLogs(): string {
  return logFiles()
    .map((f) => readFileSync(f, 'utf8'))
    .join('');
}
