import type { Metadata } from 'next';
import { Alert, Card, PageHeader } from '@pos/ui';
import { backend } from '@/lib/backend';
import { HolidayForm, HolidayRow, SyncVnButton } from './HolidayControls';

export const metadata: Metadata = { title: 'Kỳ nghỉ' };

interface Holiday {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  auto: boolean;
  disabled: boolean;
}

const fmt = (d: string) => d.split('-').reverse().join('/');

export default async function HolidaysPage() {
  const holidays = await backend<Holiday[]>('/admin/holidays');
  return (
    <div className="page">
      <PageHeader title="Kỳ nghỉ" subtitle="Hạn gói rơi vào kỳ nghỉ (Tết, lễ dài) → các mốc ân hạn / khoá tự lùi sang sau kỳ nghỉ" />
      <Alert tone="info" className="mb">
        Ví dụ: shop hết hạn mùng 2 Tết, kỳ nghỉ 25 tháng Chạp → mùng 6 → mốc khoá lùi đúng số ngày nghỉ còn lại, shop không bị khoá giữa Tết. Lễ Việt Nam (Tết
        Dương lịch, Tết Nguyên đán, Giỗ Tổ, 30/4–1/5, Quốc khánh) của năm nay và năm sau được hệ thống tự thêm; lễ tự động chỉ tắt được, không xoá. Thêm / xoá / tắt
        kỳ nghỉ áp dụng ngay.
      </Alert>
      <div className="detail-grid">
        <Card title={`Đã cấu hình · ${holidays.length}`} actions={<SyncVnButton />} flush>
          {holidays.length === 0 ? (
            <p className="muted" style={{ padding: 20 }}>
              Chưa có kỳ nghỉ nào.
            </p>
          ) : (
            <table className="ui-table">
              <tbody>
                {holidays.map((h) => (
                  <HolidayRow
                    key={h.id}
                    id={h.id}
                    name={h.name}
                    range={h.startsOn === h.endsOn ? fmt(h.startsOn) : `${fmt(h.startsOn)} → ${fmt(h.endsOn)}`}
                    auto={h.auto}
                    disabled={h.disabled}
                  />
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
