'use client';

import { useState, useTransition } from 'react';
import { Archive, ArchiveRestore, Cloud } from 'lucide-react';
import { Badge, Button, Card, Modal, useToast } from '@pos/ui';
import type { CloudData } from '@/lib/types';
import { archiveCloudData, restoreCloudData } from '../../../actions';

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const kb = (n: number) => (n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const ENTITY: Record<string, string> = {
  orders: 'Đơn hàng',
  order_items: 'Dòng đơn',
  payments: 'Thanh toán',
  products: 'Sản phẩm',
  product_serials: 'Serial',
  stock_movements: 'Xuất nhập kho',
  customers: 'Khách hàng',
  staff: 'Nhân viên',
  categories: 'Danh mục',
  cash_entries: 'Thu chi',
};

/** Dữ liệu máy POS đã đồng bộ lên cloud + lưu trữ lạnh (H+180). Dữ liệu trên máy shop không bị ảnh hưởng. */
export function CloudDataCard({ tenantId, data }: { tenantId: string; data: CloudData }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<'archive' | 'restore' | null>(null);
  const [pending, start] = useTransition();
  const waiting = data.archives.filter((a) => !a.restoredAt);

  const run = () =>
    start(async () => {
      const kind = confirm;
      setConfirm(null);
      const r = kind === 'archive' ? await archiveCloudData(tenantId) : await restoreCloudData(tenantId);
      if (r.ok) toast.success(kind === 'archive' ? 'Đã lưu trữ dữ liệu cloud' : 'Đã khôi phục dữ liệu cloud');
      else toast.error('Không thực hiện được', r.error);
    });

  return (
    <Card
      title={
        <span className="row">
          <Cloud size={17} /> Dữ liệu cloud
        </span>
      }
      description="Dữ liệu máy POS đã đồng bộ — dùng cho cổng chủ shop và máy POS mới"
      actions={
        waiting.length > 0 ? (
          <Button size="sm" icon={ArchiveRestore} loading={pending} onClick={() => setConfirm('restore')}>
            Khôi phục
          </Button>
        ) : data.total > 0 ? (
          <Button size="sm" variant="ghost" icon={Archive} loading={pending} onClick={() => setConfirm('archive')}>
            Lưu trữ
          </Button>
        ) : null
      }
    >
      {data.total === 0 && waiting.length === 0 ? (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Chưa có dữ liệu đồng bộ.
        </p>
      ) : (
        <dl className="kv">
          <dt>Bản ghi</dt>
          <dd>
            {data.total.toLocaleString('vi-VN')}
            {data.entities.length > 0 && (
              <div className="muted" style={{ fontSize: 12.5 }}>
                {data.entities.map((e) => `${ENTITY[e.entity] ?? e.entity} ${e.count}`).join(' · ')}
              </div>
            )}
          </dd>
          <dt>Nhận lần cuối</dt>
          <dd>{data.lastReceivedAt ? dateTime.format(new Date(data.lastReceivedAt)) : '—'}</dd>
          {waiting.map((a) => (
            <div key={a.id} style={{ display: 'contents' }}>
              <dt>Đang lưu trữ</dt>
              <dd>
                <Badge tone="neutral">{a.rowCount.toLocaleString('vi-VN')} bản ghi · nén {kb(a.gzBytes)}</Badge>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  từ {dateTime.format(new Date(a.createdAt))}, giữ đến {dateTime.format(new Date(a.expiresAt))}
                </div>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {confirm && (
        <Modal
          title={confirm === 'archive' ? 'Lưu trữ dữ liệu cloud?' : 'Khôi phục dữ liệu cloud?'}
          size="sm"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Huỷ</Button>
              <Button variant="primary" loading={pending} onClick={run}>
                {confirm === 'archive' ? 'Lưu trữ' : 'Khôi phục'}
              </Button>
            </>
          }
        >
          <p>
            {confirm === 'archive'
              ? 'Nén dữ liệu cloud của shop, giữ tới 12 tháng kể từ ngày hết hạn gói (ít nhất 30 ngày, có báo shop trước khi xoá). Máy POS và cổng chủ shop không đồng bộ được cho tới khi khôi phục. Dữ liệu trên máy shop không bị xoá.'
              : 'Giải nén dữ liệu về lại — thường tự chạy khi shop gia hạn. Máy POS sẽ kéo lại dữ liệu ở lần đồng bộ kế tiếp.'}
          </p>
        </Modal>
      )}
    </Card>
  );
}
