import { useEffect, useState } from 'react';
import { Button } from './Button';
import { cx } from './cx';
import { Input, Select } from './Input';

export interface RangeOption<T extends string> {
  id: T;
  label: string;
}

interface RangeSelectProps<T extends string> {
  /** Mốc đang chọn; customId = tự chọn ngày. */
  value: T;
  options: RangeOption<T>[];
  /** Id của mục "Tuỳ chọn" (phải có trong options). */
  customId: T;
  /** Khoảng tự chọn hiện tại (YYYY-MM-DD) — điền sẵn vào ô ngày. */
  from?: string;
  to?: string;
  onChange: (value: T) => void;
  /** Bấm "Xem" sau khi chọn đủ từ ngày – đến ngày. */
  onCustom: (from: string, to: string) => void;
  className?: string;
}

/**
 * Bộ lọc khoảng thời gian dạng ô chọn: các mốc nhanh (Hôm nay, 7 ngày…) + "Tuỳ chọn".
 * Chọn "Tuỳ chọn" thì hiện thêm ô Từ ngày – Đến ngày và nút Xem.
 */
export function RangeSelect<T extends string>({ value, options, customId, from = '', to = '', onChange, onCustom, className }: RangeSelectProps<T>) {
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  useEffect(() => {
    setF(from);
    setT(to);
  }, [from, to]);

  return (
    <div className={cx('ui-range', className)}>
      <Select className="ui-range__select" aria-label="Khoảng thời gian" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </Select>
      {value === customId && (
        <form
          className="ui-range__custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (f && t && f <= t) onCustom(f, t);
          }}
        >
          <Input type="date" aria-label="Từ ngày" value={f} max={t || undefined} onChange={(e) => setF(e.target.value)} />
          <span className="ui-range__sep">→</span>
          <Input type="date" aria-label="Đến ngày" value={t} min={f || undefined} onChange={(e) => setT(e.target.value)} />
          <Button type="submit" variant="primary" disabled={!f || !t || f > t}>
            Xem
          </Button>
        </form>
      )}
    </div>
  );
}
