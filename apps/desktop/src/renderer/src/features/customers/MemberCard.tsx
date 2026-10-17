import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { formatMemberCode, type MemberSummary } from '@shared/loyalty';
import { formatVnd } from '@pos/ui';

/** Màu thẻ theo thứ hạng (hạng đầu tiên = màu đầu tiên). */
const CARD_COLORS: [string, string][] = [
  ['#2563eb', '#1e3a8a'],
  ['#64748b', '#1e293b'],
  ['#d97706', '#78350f'],
  ['#7c3aed', '#3b0764'],
  ['#059669', '#064e3b'],
  ['#e11d48', '#4c0519'],
];

export function cardColors(tierIndex: number): [string, string] {
  return CARD_COLORS[Math.max(0, tierIndex) % CARD_COLORS.length]!;
}

interface CardData {
  member: MemberSummary;
  shopName: string;
  /** Vị trí hạng trong danh sách hạng (để chọn màu); -1 = chưa có hạng. */
  tierIndex: number;
  /** Hiện điểm + hạng (shop bật tích điểm). */
  showLoyalty: boolean;
}

const qrOf = (code: string) => QRCode.toDataURL(code, { errorCorrectionLevel: 'M', margin: 1, width: 320, color: { dark: '#0f172a', light: '#ffffff' } });

/** Thẻ thành viên điện tử: khách chụp lại / lưu ảnh, đưa QR khi thanh toán để quầy quét chọn khách. */
export function MemberCard({ member, shopName, tierIndex, showLoyalty }: CardData) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    void qrOf(member.memberCode).then(setQr);
  }, [member.memberCode]);
  const [from, to] = cardColors(tierIndex);
  return (
    <div className="member-card" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}>
      <div className="member-card__top">
        <span className="member-card__shop">{shopName || 'Cửa hàng'}</span>
        <span className="member-card__label">THẺ THÀNH VIÊN</span>
      </div>
      <div className="member-card__body">
        <div className="member-card__info">
          <div className="member-card__name">{member.customer.name}</div>
          {member.customer.phone && <div className="member-card__phone">{member.customer.phone}</div>}
          {showLoyalty && member.tier && <span className="member-card__tier">{member.tier.name}</span>}
          {showLoyalty && (
            <div className="member-card__points">
              <b>{formatVnd(member.points)}</b> điểm
            </div>
          )}
        </div>
        <div className="member-card__qr">{qr && <img src={qr} alt="QR thẻ thành viên" />}</div>
      </div>
      <div className="member-card__code">{formatMemberCode(member.memberCode)}</div>
    </div>
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Cắt chữ dài cho vừa chiều ngang. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

/** Vẽ thẻ ra ảnh PNG (tỉ lệ thẻ ATM 85,6 × 54 mm) — để lưu / gửi Zalo cho khách. */
export async function memberCardPng({ member, shopName, tierIndex, showLoyalty }: CardData): Promise<Blob> {
  const W = 1012;
  const H = 638;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const [from, to] = cardColors(tierIndex);
  const font = `'Inter Variable', 'Segoe UI', Arial, sans-serif`;

  // Nền bo góc
  const r = 40;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, r);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Vòng tròn trang trí
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  ctx.arc(W - 120, -40, 260, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 40px ${font}`;
  ctx.fillText(fit(ctx, (shopName || 'Cửa hàng').toUpperCase(), 560), 60, 90);
  ctx.font = `600 24px ${font}`;
  ctx.globalAlpha = 0.85;
  ctx.textAlign = 'right';
  ctx.fillText('THẺ THÀNH VIÊN', W - 60, 88);
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;

  ctx.font = `700 56px ${font}`;
  ctx.fillText(fit(ctx, member.customer.name, 560), 60, 230);
  let y = 280;
  if (member.customer.phone) {
    ctx.font = `400 32px ${font}`;
    ctx.globalAlpha = 0.9;
    ctx.fillText(member.customer.phone, 60, y);
    ctx.globalAlpha = 1;
    y += 70;
  }
  if (showLoyalty && member.tier) {
    ctx.font = `700 30px ${font}`;
    const w = ctx.measureText(member.tier.name).width + 48;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.roundRect(60, y - 38, w, 52, 26);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(member.tier.name, 84, y - 2);
    y += 70;
  }
  if (showLoyalty) {
    ctx.font = `400 30px ${font}`;
    ctx.fillText(`${formatVnd(member.points)} điểm`, 60, y);
  }

  // QR trên nền trắng
  const qrSize = 300;
  const qx = W - 60 - qrSize;
  const qy = 150;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(qx - 16, qy - 16, qrSize + 32, qrSize + 32, 20);
  ctx.fill();
  ctx.drawImage(await loadImage(await qrOf(member.memberCode)), qx, qy, qrSize, qrSize);

  ctx.fillStyle = '#fff';
  ctx.font = `600 40px 'Cascadia Mono', Consolas, monospace`;
  ctx.fillText(formatMemberCode(member.memberCode), 60, H - 60);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh thẻ'))), 'image/png'));
}
