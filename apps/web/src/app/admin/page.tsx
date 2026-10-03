import { redirect } from 'next/navigation';

// Trang Tổng quan (MRR, shop sắp hết hạn…) làm sau khi có hoá đơn — tạm vào danh sách cửa hàng.
export default function AdminHome() {
  redirect('/admin/tenants');
}
