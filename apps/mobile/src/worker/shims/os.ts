/** node:os cho Worker: license/index.ts gửi tên máy + hệ điều hành lúc kích hoạt (hiện ở Admin / Cổng chủ shop). */
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;

function device(): { name: string; os: string } {
  const android = /Android ([\d.]+)/.exec(ua);
  if (android) {
    // "…; Android 13; SM-A536E) …" → model máy
    const model = /Android [\d.]+; ([^;)]+)/.exec(ua)?.[1]?.trim();
    return { name: model && model !== 'K' ? model : 'Android', os: `Android ${android[1]}` };
  }
  const ios = /(iPhone|iPad).*OS ([\d_]+)/.exec(ua);
  if (ios) return { name: ios[1]!, os: `iOS ${ios[2]!.replace(/_/g, '.')}` };
  if (/Windows/.test(ua)) return { name: 'Trình duyệt Windows', os: 'Windows' };
  if (/Mac OS X/.test(ua)) return { name: 'Trình duyệt Mac', os: 'macOS' };
  return { name: 'Trình duyệt', os: 'Web' };
}

export const hostname = (): string => `${device().name} (app web)`;
export const platform = (): string => device().os;
export const release = (): string => '';
