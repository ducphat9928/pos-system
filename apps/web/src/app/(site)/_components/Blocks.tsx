import type { ReactNode } from 'react';
import { ArrowRight, type LucideIcon } from 'lucide-react';

/** Phần mở đầu mỗi trang: chữ bên trái, minh hoạ bên phải (xếp dọc trên điện thoại). */
export function PageHero({
  eyebrow,
  title,
  text,
  visual,
  secondary,
  ctaLabel = 'Dùng thử miễn phí',
}: {
  eyebrow: string;
  title: ReactNode;
  text: ReactNode;
  visual: ReactNode;
  secondary?: { href: string; label: string };
  /** Chữ trên nút chính (mở hộp đăng ký). */
  ctaLabel?: string;
}) {
  return (
    <section className="site-hero">
      <div className="site-container site-hero__inner">
        <div className="site-hero__copy">
          <span className="site-eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p>{text}</p>
          <div className="site-hero__actions">
            <a href="#lien-he" className="site-btn site-btn--primary site-btn--xl">
              {ctaLabel}
              <span className="site-btn__arrow">
                <ArrowRight size={20} />
              </span>
            </a>
            {secondary && (
              <a href={secondary.href} className="site-btn site-btn--link">
                {secondary.label} <ArrowRight size={16} />
              </a>
            )}
          </div>
        </div>
        <div className="site-hero__visual">{visual}</div>
      </div>
    </section>
  );
}

export function SectionHead({ title, text, center = true }: { title: ReactNode; text?: ReactNode; center?: boolean }) {
  return (
    <div className={center ? 'site-head site-head--center' : 'site-head'}>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}

export interface Feature {
  icon: LucideIcon;
  title: string;
  text: ReactNode;
  tag?: string;
}

export function FeatureGrid({ items, cols = 3 }: { items: Feature[]; cols?: 2 | 3 | 4 }) {
  return (
    <div className={`site-features site-features--${cols}`}>
      {items.map(({ icon: Icon, title, text, tag }) => (
        <div key={title} className="site-feature">
          <span className="site-feature__icon">
            <Icon size={22} />
          </span>
          <h3>
            {title}
            {tag && <span className="site-tag">{tag}</span>}
          </h3>
          <p>{text}</p>
        </div>
      ))}
    </div>
  );
}

/** Khối chữ + minh hoạ, đảo bên theo `reverse`. */
export function Split({ title, text, points, visual, reverse }: { title: string; text: ReactNode; points?: string[]; visual: ReactNode; reverse?: boolean }) {
  return (
    <div className={reverse ? 'site-split site-split--reverse' : 'site-split'}>
      <div className="site-split__copy">
        <h3>{title}</h3>
        <p>{text}</p>
        {points && (
          <ul className="site-checks">
            {points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="site-split__visual">{visual}</div>
    </div>
  );
}

export function Section({ id, tone, children }: { id?: string; tone?: 'soft'; children: ReactNode }) {
  return (
    <section id={id} className={tone === 'soft' ? 'site-section site-section--soft' : 'site-section'}>
      <div className="site-container">{children}</div>
    </section>
  );
}
