'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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

/** Thêm tham số lọc (bỏ qua giá trị rỗng) vào đường dẫn danh sách. */
function withParams(base: string, params: Record<string, string | undefined>): string {
  const [path, query] = base.split('?');
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  return `${path}?${qs}`;
}

/**
 * Biểu đồ cột chồng theo tháng (mỗi gói một màu). Rê chuột / Tab vào cột để xem số từng gói;
 * bảng số liệu bên dưới để đọc không cần rê chuột. Có linkBase: bấm cột → danh sách của tháng đó
 * (?month=), bấm một màu trong cột → lọc thêm theo gói (?plan=).
 */
export function MonthlyColumns({
  months,
  series,
  unit,
  empty,
  linkBase,
}: {
  months: string[];
  series: ChartSeries[];
  /** vnd: số tiền; shop: số cửa hàng (trục số nguyên). */
  unit: 'vnd' | 'shop';
  empty: string;
  linkBase?: string;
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
  // Chỉ còn một gói (đang lọc gói ở Tổng quan) → bấm cả cột cũng lọc theo gói đó
  const colPlan = shown.length === 1 ? shown[0]!.plan : undefined;
  const href = (m: string, plan?: string) => (linkBase ? withParams(linkBase, { month: m, plan }) : undefined);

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
          {months.map((m, i) => {
            const label = `${monthFull(m)}: ${format(totals[i]!)}`;
            const link = totals[i]! > 0 ? href(m, colPlan) : undefined;
            return (
              <div key={m} className={hover === i ? 'vchart__col vchart__col--on' : 'vchart__col'} onMouseEnter={() => setHover(i)}>
                {link ? (
                  <Link href={link} className="vchart__hit" aria-label={label} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                ) : (
                  <span className="vchart__hit" role="img" aria-label={label} />
                )}
                {totals[i]! > 0 && (
                  <span className="vchart__stack" style={{ height: `${(totals[i]! / top) * 100}%` }}>
                    {shown.map((s) => {
                      if ((s.values[i] ?? 0) <= 0) return null;
                      const seg = link && href(m, s.plan ?? colPlan);
                      const style = { flexGrow: s.values[i], background: s.color };
                      // Bấm một màu → lọc thêm theo gói; bàn phím dùng link cả cột (tránh quá nhiều điểm Tab)
                      return seg ? <Link key={s.key} href={seg} style={style} tabIndex={-1} aria-hidden /> : <span key={s.key} style={style} />;
                    })}
                  </span>
                )}
              </div>
            );
          })}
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
            {linkBase && <div className="chart-tip__hint">{shown.length > 1 ? 'Bấm cột để xem danh sách, bấm một màu để lọc theo gói' : 'Bấm cột để xem danh sách'}</div>}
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
export function Donut({
  slices,
  unit,
  empty,
}: {
  slices: { key: string; label: string; value: number; color: string; href?: string }[];
  unit: string;
  empty: string;
}) {
  const router = useRouter();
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
                className={s.href ? 'donut__slice' : undefined}
                onClick={s.href ? () => router.push(s.href!) : undefined}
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
        {shown.map((s) => {
          const inner = (
            <>
              <span className="chart-legend__swatch" style={{ background: s.color }} />
              <span className="donut__label">{s.label}</span>
              <b>{s.value.toLocaleString('vi-VN')}</b>
              <span className="muted">{Math.round((s.value / total) * 100)}%</span>
            </>
          );
          return (
            <li key={s.key}>
              {s.href ? (
                <Link href={s.href} className="donut__row">
                  {inner}
                </Link>
              ) : (
                <div className="donut__row">{inner}</div>
              )}
            </li>
          );
        })}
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
