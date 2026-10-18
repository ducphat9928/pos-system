/** Màu cố định theo thứ tự gói (không theo thứ hạng) — lọc gói không làm đổi màu gói còn lại. */
export const PLAN_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
/** Phần không thuộc gói nào (hoá đơn bán máy, shop chưa đăng ký gói). */
export const OTHER_COLOR = '#a8a7a0';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
  /** Giá trị ?plan= khi bấm vào phần của dãy này (id gói, hoặc none = không có gói). */
  plan?: string;
}
