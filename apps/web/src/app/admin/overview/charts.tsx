'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatVnd } from '@pos/ui/utils';
import type { ChartSeries } from './chart-colors';

/** 1.250.000 → "1,3tr" — dùng cho trục. */
function compactVnd(n: number): string {
  const short = (x: number) => (Math.round(x * 10) / 10).toLocaleString('vi-VN');
  if (n >= 1e9) return `${short(n / 1e9)} tỷ`;
  if (n >= 1e6) return `${short(n / 1e6)}tr`;
  if (n >= 1e3) return `${short(n / 1e3)}k`;
  return n.toLocaleString('vi-VN');
}

/** Vạch chia trục tròn số (0, bước, 2×bước…), tối đa ~4 khoảng. */
function niceTicks(max: number, integer: boolean): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  if (integer) step = Math.max(1, Math.ceil(step));
  const ticks = [0];
  while (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}

const monthLabel = (m: string) => `T${Number(m.slice(5))}`;
const monthFull = (m: string) => `Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}`;

/**
 * Biểu đồ cột chồng theo tháng (mỗi gói một màu). Rê chuột / Tab vào cột để xem số từng gói;
 * bảng số liệu bên dưới để đọc không cần rê chuột.
 */
export function MonthlyColumns({
  months,
  series,
  unit,
  empty,
}: {
  months: string[];
  series: ChartSeries[];
  /** vnd: số tiền; shop: số cửa hàng (trục số nguyên). */
  unit: 'vnd' | 'shop';
  empty: string;
}) {
  const integer = unit === 'shop';
  const format = (n: number) => (integer ? `${n.toLocaleString('vi-VN')} shop` : `${formatVnd(n)}đ`);
  const axisFormat = (n: number) => (integer ? n.toLocaleString('vi-VN') : compactVnd(n));
  const [hover, setHover] = useState<number | null>(null);
  const shown = series.filter((s) => s.values.some((v) => v > 0));
  const totals = months.map((_, i) => shown.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const ticks = niceTicks(Math.max(...totals, 0), integer);
  const top = ticks[ticks.length - 1]!;
  const n = months.length;

  return (
    <div className="vchart">
      {shown.length > 1 && (
        <ul className="chart-legend">
          {shown.map((s) => (
            <li key={s.key}>
              <span className="chart-legend__swatch" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div className="vchart__plot">
        {ticks.map((t) => (
          <div key={t} className="vchart__grid" style={{ bottom: `${(t / top) * 100}%` }}>
            <span>{axisFormat(t)}</span>
          </div>
        ))}
        <div className="vchart__cols" onMouseLeave={() => setHover(null)}>
          {months.map((m, i) => (
            <button
              key={m}
              type="button"
              className={hover === i ? 'vchart__col vchart__col--on' : 'vchart__col'}
              aria-label={`${monthFull(m)}: ${format(totals[i]!)}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              {totals[i]! > 0 && (
                <span className="vchart__stack" style={{ height: `${(totals[i]! / top) * 100}%` }}>
                  {shown.map((s) =>
                    (s.values[i] ?? 0) > 0 ? <span key={s.key} style={{ flexGrow: s.values[i], background: s.color }} /> : null,
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
        {totals.every((t) => t === 0) && <p className="vchart__empty">{empty}</p>}
        {hover !== null && totals[hover]! > 0 && (
          <div
            className="chart-tip"
            style={
              hover < n / 2
                ? { left: `${((hover + 0.5) / n) * 100}%`, transform: 'translateX(-12px)' }
                : { right: `${((n - hover - 0.5) / n) * 100}%`, transform: 'translateX(12px)' }
            }
          >
            <div className="chart-tip__title">{monthFull(months[hover]!)}</div>
            <div className="chart-tip__total">{format(totals[hover]!)}</div>
            {shown.length > 1 &&
              shown
                .filter((s) => (s.values[hover] ?? 0) > 0)
                .map((s) => (
                  <div key={s.key} className="chart-tip__row">
                    <span className="chart-tip__key" style={{ background: s.color }} />
                    <b>{format(s.values[hover]!)}</b>
                    <span className="muted">{s.label}</span>
                  </div>
                ))}
          </div>
        )}
      </div>
      <div className="vchart__x" aria-hidden>
        {months.map((m) => (
          <span key={m}>{monthLabel(m)}</span>
        ))}
      </div>
      <details className="chart-table">
        <summary>Xem bảng số liệu</summary>
        <div className="ui-table-wrap">
          <table className="ui-table">
            <thead>
              <tr>
                <th>Tháng</th>
                {shown.length > 1 && shown.map((s) => <th key={s.key} className="num">{s.label}</th>)}
                <th className="num">Tổng</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m}>
                  <td>{monthFull(m)}</td>
                  {shown.length > 1 && shown.map((s) => <td key={s.key} className="num">{format(s.values[i] ?? 0)}</td>)}
                  <td className="num">
                    <b>{format(totals[i]!)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Biểu đồ tròn (vành khuyên): tổng ở giữa, chú thích kèm số và % bên cạnh (không cần rê chuột). */
export function Donut({ slices, unit, empty }: { slices: { key: string; label: string; value: number; color: string }[]; unit: string; empty: string }) {
  const shown = slices.filter((s) => s.value > 0);
  const total = shown.reduce((s, x) => s + x.value, 0);
  if (total === 0) return <p className="muted" style={{ margin: 0 }}>{empty}</p>;
  const r = 15.9155; // chu vi = 100 → dasharray tính thẳng theo %
  const gap = shown.length > 1 ? 0.6 : 0;
  let offset = 0;
  return (
    <div className="donut">
      <div className="donut__chart" role="img" aria-label={shown.map((s) => `${s.label}: ${s.value} ${unit}`).join(', ')}>
        <svg viewBox="0 0 36 36" aria-hidden>
          <circle cx="18" cy="18" r={r} fill="none" stroke="var(--border)" strokeWidth="4" />
          {shown.map((s) => {
            const pct = (s.value / total) * 100;
            const el = (
              <circle
                key={s.key}
                cx="18"
                cy="18"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth="4"
                strokeDasharray={`${Math.max(pct - gap, 0.1)} ${100 - Math.max(pct - gap, 0.1)}`}
                strokeDashoffset={-offset}
              >
                <title>{`${s.label}: ${s.value.toLocaleString('vi-VN')} ${unit}`}</title>
              </circle>
            );
            offset += pct;
            return el;
          })}
        </svg>
        <div className="donut__center">
          <b>{total.toLocaleString('vi-VN')}</b>
          <span>{unit}</span>
        </div>
      </div>
      <ul className="donut__legend">
        {shown.map((s) => (
          <li key={s.key}>
            <span className="chart-legend__swatch" style={{ background: s.color }} />
            <span>{s.label}</span>
            <b>{s.value.toLocaleString('vi-VN')}</b>
            <span className="muted">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Biểu đồ thanh ngang, mỗi dòng có nhãn và số ngay bên cạnh (không cần rê chuột). */
export function BarList({ rows, empty }: { rows: { key: string; label: string; value: number; display: string; color: string; href?: string }[]; empty: string }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  if (rows.length === 0) return <p className="muted" style={{ margin: 0 }}>{empty}</p>;
  return (
    <ul className="hbars">
      {rows.map((r) => {
        const inner = (
          <>
            <span className="hbars__label">{r.label}</span>
            <span className="hbars__track">
              <span className="hbars__bar" style={{ width: `${max ? Math.max((r.value / max) * 100, 1.5) : 0}%`, background: r.color }} />
            </span>
            <span className="hbars__value">{r.display}</span>
          </>
        );
        return <li key={r.key}>{r.href ? <Link href={r.href} className="hbars__row">{inner}</Link> : <div className="hbars__row">{inner}</div>}</li>;
      })}
    </ul>
  );
}
