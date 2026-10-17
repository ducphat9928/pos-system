import 'server-only';
import { cookies } from 'next/headers';
import { PAGE_SIZE_COOKIE, parsePageSize } from './page-size';

export async function getPageSize(): Promise<number> {
  return parsePageSize((await cookies()).get(PAGE_SIZE_COOKIE)?.value);
}

/** Trang hiện tại (?page=, từ 1) + số dòng mỗi trang → tham số limit/offset gửi backend. */
export async function paging(pageParam: string | undefined) {
  const size = await getPageSize();
  const page = Math.max(1, Math.floor(Number(pageParam)) || 1);
  return { page, size, query: `limit=${size}&offset=${(page - 1) * size}` };
}
