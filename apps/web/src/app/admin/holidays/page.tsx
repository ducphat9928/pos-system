import type { Metadata } from 'next';
import { Alert, Card, PageHeader } from '@pos/ui';
import { backend } from '@/lib/backend';
import { HolidayForm, HolidayRow } from './HolidayControls';

export const metadata: Metadata = { title: 'Kỳ nghỉ' };

interface Holiday {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

const fmt = (d: string) => d.split('-').reverse().join('/');

export default async function HolidaysPage() {
  const holidays = await backend<Holiday[]>('/admin/holidays');
  return (
    <div className="page">
      <PageHeader title="Kỳ nghỉ" subtitle="Hạn gói rơi vào kỳ nghỉ (Tết, lễ dài) → các mốc ân hạn / khoá tự lùi sang sau kỳ nghỉ" />
      <Alert tone="info" className="mb">
        Ví dụ: shop hết hạn mùng 2 Tết, kỳ nghỉ 25 tháng Chạp → mùng 6 → mốc khoá lùi đúng số ngày nghỉ còn lại, shop không bị khoá giữa Tết. Thêm / xoá kỳ nghỉ
        áp dụng ngay.
      </Alert>
      <div className="detail-grid">
        <Card title={`Đã cấu hình · ${holidays.length}`} flush>
          {holidays.length === 0 ? (
            <p className="muted" style={{ padding: 20 }}>
              Chưa có kỳ nghỉ nào.
            </p>
          ) : (
            <table className="ui-table">
              <tbody>
                {holidays.map((h) => (
                  <HolidayRow key={h.id} id={h.id} name={h.name} range={`${fmt(h.startsOn)} → ${fmt(h.endsOn)}`} />
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Thêm kỳ nghỉ">
          <HolidayForm />
        </Card>
      </div>
    </div>
  );
}
