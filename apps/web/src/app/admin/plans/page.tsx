import type { Metadata } from 'next';
import { Alert, PageHeader } from '@pos/ui';
import { formatVnd } from '@pos/ui/utils';
import { backend } from '@/lib/backend';
import { FEATURE_LABEL, type Plan, type PlanFeatureKey } from '@/lib/types';
import { EditPlanButton } from './EditPlanButton';

export const metadata: Metadata = { title: 'Gói cước' };

const VERTICALS = [
  { id: 'retail', label: 'Bán lẻ & Thiết bị' },
  { id: 'fnb', label: 'Nhà hàng & Dịch vụ (F&B, Spa, Nail)' },
] as const;

export default async function PlansPage() {
  const plans = await backend<Plan[]>('/admin/plans');

  return (
    <div className="page">
      <PageHeader title="Gói cước" subtitle="Bảng giá theo docs/BOOTSTRAPPED_POS_PLAN.md · không phí khởi tạo, đóng tháng / 6 tháng / năm" />
      <Alert tone="info">Đổi giá chỉ áp dụng cho khách đăng ký mới — khách đang dùng giữ giá đã chụp lúc đăng ký.</Alert>

      {VERTICALS.map((v) => (
        <section key={v.id}>
          <h2 className="section-title">{v.label}</h2>
          <div className="plan-grid">
            {plans
              .filter((p) => p.vertical === v.id)
              .map((p) => (
                <article key={p.id} className="plan-card">
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <h3 style={{ fontSize: 16 }}>{p.name}</h3>
                      <span className="mono muted" style={{ fontSize: 12 }}>
                        {p.code}
                        {!p.isPublic && ' · ẩn'}
                      </span>
                    </div>
                    <EditPlanButton plan={p} />
                  </div>
                  <div className="plan-card__price">
                    {formatVnd(p.priceMonthly)}đ <small>/ tháng</small>
                  </div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    6 tháng: {formatVnd(p.priceSemiannual)}đ · Năm: {formatVnd(p.priceYearly)}đ
                  </div>
                  <p style={{ fontSize: 13.5 }}>{p.description}</p>
                  <div style={{ fontSize: 13 }}>
                    <b>{p.limits.maxPosDevices}</b> máy POS · {p.limits.maxStaff > 0 ? <><b>{p.limits.maxStaff}</b> thu ngân / nhân viên</> : <b>chỉ chủ shop</b>} ·{' '}
                    {p.limits.maxProducts ? (
                      <>
                        <b>{formatVnd(p.limits.maxProducts)}</b> sản phẩm
                      </>
                    ) : (
                      'không giới hạn sản phẩm'
                    )}
                  </div>
                  <ul>
                    {/* Tính năng có trong gói lên trước, tính năng không có (gạch) xuống cuối — giữ thứ tự gốc trong từng nhóm */}
                    {(Object.keys(FEATURE_LABEL) as PlanFeatureKey[])
                      .sort((a, b) => Number(p.features[b]) - Number(p.features[a]))
                      .map((k) => (
                        <li key={k} className={p.features[k] ? '' : 'off'}>
                          {p.features[k] ? '✓' : '–'} {FEATURE_LABEL[k]}
                        </li>
                      ))}
                  </ul>
                </article>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
