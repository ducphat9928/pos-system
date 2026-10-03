/** UUID v4 do client sinh ra (offline-first: không phụ thuộc server để có id). */
export type ID = string;

/** Thời điểm dạng ISO 8601 UTC, ví dụ "2026-10-03T08:00:00.000Z". */
export type ISODateString = string;

/** Tiền VND, luôn là số nguyên (không dùng số thực để tránh lỗi làm tròn). */
export type VND = number;

/** Trường bắt buộc cho mọi bản ghi được đồng bộ giữa desktop và backend. */
export interface SyncMeta {
  id: ID;
  createdAt: ISODateString;
  updatedAt: ISODateString;
  /** Xoá mềm: khác null nghĩa là đã xoá, vẫn giữ để đồng bộ sang máy khác. */
  deletedAt: ISODateString | null;
  /** Tăng 1 mỗi lần sửa; dùng cùng updatedAt để giải quyết xung đột. */
  version: number;
  /** Thiết bị đã sửa bản ghi lần cuối. */
  deviceId: ID;
}
