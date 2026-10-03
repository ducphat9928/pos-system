import { redirect } from 'next/navigation';

// Landing page công khai sẽ làm sau (trang giá — BOOTSTRAPPED_POS_PLAN). Tạm thời vào thẳng Admin.
export default function Home() {
  redirect('/admin/tenants');
}
