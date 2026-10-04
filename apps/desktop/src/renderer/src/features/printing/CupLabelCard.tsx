import { useEffect, useState } from 'react';
import { CupSoda, Printer } from 'lucide-react';
import type { CupLabelSettings } from '@shared/cup-label';
import { Alert, Button, Card, Checkbox, Field, FormGrid, Row, Select, Stack, useToast } from '@pos/ui';
import './printing.css';

/**
 * Tem dán ly / món (cafe, trà sữa): mỗi ly một tem — in bằng máy in tem mã vạch (thẻ bên dưới).
 * Lưu ngay khi đổi, riêng từng máy tính; xem trước tem mẫu theo cài đặt.
 */
export function CupLabelCard() {
  const toast = useToast();
  const [s, setS] = useState<CupLabelSettings | null>(null);
  const [html, setHtml] = useState('');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void window.pos.cupLabels.getSettings().then(setS);
  }, []);

  useEffect(() => {
    if (s) void window.pos.cupLabels.preview(s).then(setHtml, () => setHtml(''));
  }, [s]);

  if (!s) return null;
  const update = async (patch: Partial<CupLabelSettings>) => {
    try {
      setS(await window.pos.cupLabels.updateSettings({ ...s, ...patch }));
    } catch (e) {
      toast.error('Không lưu được cài đặt tem dán ly', (e as Error).message);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      await window.pos.cupLabels.printTest();
      toast.success('Đã gửi lệnh in tem thử');
    } catch (e) {
      toast.error('Không in được tem thử', (e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card
      title={
        <span className="row">
          <CupSoda size={18} /> Tem dán ly / món
        </span>
      }
      description="Cafe, trà sữa: mỗi ly một tem — số đơn, bàn / mang đi, tên món, ghi chú · in bằng máy in tem bên dưới"
      actions={
        s.enabled && (
          <Button size="sm" icon={Printer} loading={testing} onClick={() => void test()}>
            In thử
          </Button>
        )
      }
    >
      <div className="cup-card">
        <Stack gap={14}>
          <Checkbox checked={s.enabled} onChange={(v) => void update({ enabled: v })} label="Bật in tem dán ly trên máy này" />
          {s.enabled && (
            <>
              <Stack gap={8}>
                <Checkbox checked={s.onCheckout} onChange={(v) => void update({ onCheckout: v })} label="Tự in khi thanh toán ở quầy (bán mang đi)" />
                <Checkbox checked={s.onKitchen} onChange={(v) => void update({ onKitchen: v })} label="Tự in món vừa gửi bếp (gọi món tại bàn)" />
              </Stack>
              <FormGrid>
                <Field label="Khổ tem" hint="Đặt cùng khổ trong driver máy in tem">
                  <Select value={s.size} onChange={(e) => void update({ size: e.target.value as CupLabelSettings['size'] })}>
                    <option value="40x30">40 × 30 mm (phổ biến)</option>
                    <option value="50x30">50 × 30 mm</option>
                    <option value="35x22">35 × 22 mm (tem nhỏ)</option>
                  </Select>
                </Field>
              </FormGrid>
              <Row gap={20} style={{ flexWrap: 'wrap' }}>
                <Checkbox checked={s.showPrice} onChange={(v) => void update({ showPrice: v })} label="In giá món" />
                <Checkbox checked={s.showShopName} onChange={(v) => void update({ showShopName: v })} label="In tên quán" />
              </Row>
              {!s.onCheckout && !s.onKitchen && <Alert tone="info">Đang tắt tự in — bấm “In tem ly” ở đơn hàng / bàn để in.</Alert>}
            </>
          )}
        </Stack>
        {s.enabled && html && (
          <div className="cup-card__preview">
            <span className="ui-field__label">Xem trước (tem 1/3)</span>
            <iframe title="Tem dán ly mẫu" srcDoc={html} sandbox="" className={`cup-card__frame cup-card__frame--${s.size}`} />
          </div>
        )}
      </div>
    </Card>
  );
}
