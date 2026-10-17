import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

/**
 * Gọi backend từ phía server Next (Server Component / Server Action).
 * Token Admin nằm trong cookie httpOnly — JavaScript ở trình duyệt không đọc được.
 */

export const TOKEN_COOKIE = 'pos_admin_token';
const BACKEND_URL = process.env['BACKEND_URL'] ?? 'http://localhost:4000';

export class BackendError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(TOKEN_COOKIE)?.value;
}

type BackendInit = { method?: string; body?: unknown; auth?: boolean; headers?: Record<string, string> };

export async function backend<T>(path: string, init: BackendInit = {}): Promise<T> {
  return (await request<T>(path, init)).data;
}

/** API danh sách có phân trang: kèm tổng số dòng khớp bộ lọc (header X-Total-Count). */
export async function backendList<T>(path: string, init: BackendInit = {}): Promise<{ data: T; total: number }> {
  const { data, res } = await request<T>(path, init);
  return { data, total: Number(res.headers.get('x-total-count')) || 0 };
}

async function request<T>(path: string, init: BackendInit): Promise<{ data: T; res: Response }> {
  const token = init.auth === false ? undefined : await getToken();
  let res: Response;
  try {
    res = await fetch(BACKEND_URL + path, {
      method: init.method ?? 'GET',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
    });
  } catch {
    throw new BackendError(503, 'Không kết nối được máy chủ backend. Kiểm tra `pnpm dev:backend` đã chạy chưa.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; issues?: { path: string; message: string }[] };
  if (!res.ok) {
    // Hết phiên đăng nhập ở trang cần quyền → về màn đăng nhập.
    if (res.status === 401 && init.auth !== false) redirect('/login?expired=1');
    throw new BackendError(res.status, data.error ?? `Lỗi ${res.status}`, data.issues);
  }
  return { data: data as T, res };
}

/** Kết quả trả về cho form (useActionState). */
export type ActionResult =
  | { ok: true; message?: string }
  | {
      ok: false;
      error: string;
      /** Lỗi theo từng ô (từ zod issues của backend). */
      fields?: Record<string, string>;
      /**
       * Giá trị vừa gửi. React 19 reset form sau mỗi action — form dùng giá trị này làm defaultValue
       * để người dùng không phải gõ lại khi bị lỗi.
       */
      values?: Record<string, string>;
    };

export function formValues(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  form.forEach((v, k) => {
    if (typeof v === 'string' && !k.startsWith('$')) out[k] = v;
  });
  return out;
}

export function toActionError(err: unknown, values?: Record<string, string>): ActionResult {
  if (err instanceof BackendError) {
    const fields = Object.fromEntries((err.issues ?? []).map((i) => [i.path, i.message]));
    return { ok: false, error: err.message, fields, values };
  }
  // redirect() ném lỗi đặc biệt — phải để Next xử lý.
  throw err;
}
