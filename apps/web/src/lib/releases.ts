/** Bản cài mới nhất do backend phục vụ ở /updates — dùng cho trang Tải app (cổng chủ shop + trang công khai /tai-app). */
const BACKEND_URL = (process.env['BACKEND_URL'] ?? 'http://localhost:4000').replace(/\/+$/, '');
const PUBLIC_BACKEND_URL = (process.env['PUBLIC_BACKEND_URL'] || BACKEND_URL).replace(/\/+$/, '');

export interface Release {
  version: string;
  url: string;
  size: number | null;
}

async function fetchText(path: string): Promise<string | null> {
  try {
    const res = await fetch(BACKEND_URL + path, { cache: 'no-store', signal: AbortSignal.timeout(5_000) });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Bản cài Windows mới nhất: latest.yml của electron-builder (nguồn generic, backend /updates). */
export async function windowsRelease(): Promise<Release | null> {
  const yml = await fetchText('/updates/latest.yml');
  const version = yml?.match(/^version:\s*['"]?([^'"\s]+)/m)?.[1];
  const file = yml?.match(/^path:\s*['"]?([^'"\n]+?)['"]?\s*$/m)?.[1];
  if (!version || !file) return null;
  const size = yml?.match(/^\s+size:\s*(\d+)/m)?.[1];
  return { version, url: `${PUBLIC_BACKEND_URL}/updates/${encodeURIComponent(file)}`, size: size ? Number(size) : null };
}

/** Bản APK mới nhất: android/latest.json (apps/mobile/scripts/publish-apk.mjs). */
export async function androidRelease(): Promise<Release | null> {
  const raw = await fetchText('/updates/android/latest.json');
  try {
    const j = raw ? (JSON.parse(raw) as { version?: string; file?: string; size?: number }) : null;
    if (!j?.version || !j.file) return null;
    return { version: j.version, url: `${PUBLIC_BACKEND_URL}/updates/android/${encodeURIComponent(j.file)}`, size: j.size ?? null };
  } catch {
    return null;
  }
}

export const formatSize = (bytes: number | null) => (bytes ? ` · ${(bytes / 1024 / 1024).toFixed(0)} MB` : '');
