/** Số dòng mỗi trang ở các danh sách Web Admin — lưu trong cookie để mọi trang dùng chung và nhớ cho lần sau. */
export const PAGE_SIZES = [10, 20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 20;
export const PAGE_SIZE_COOKIE = 'admin_page_size';

export function parsePageSize(v: string | undefined): number {
  const n = Number(v);
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE;
}
