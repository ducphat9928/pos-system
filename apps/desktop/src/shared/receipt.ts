import type { OrderDetail, ReceiptQrMode, ShopSettings, Voucher } from './ipc';
import { BRAND, buildVietQr, optionsLabel } from '@pos/shared-types';

/**
 * Mẫu hoá đơn nhiệt (K80 / K58) dạng HTML — hàm thuần, dùng chung cho:
 * - main process: in thật qua driver Windows (webContents.print)
 * - renderer: xem trước trong <iframe srcDoc>
 * In bằng driver (thay vì lệnh ESC/POS thô) để tiếng Việt có dấu luôn đúng trên mọi máy in.
 */

export type PaperWidth = 80 | 58;

export interface ReceiptOptions {
  paperWidth: PaperWidth;
  /** Chỉ có khi in ngay sau thanh toán tiền mặt (DB không lưu tiền khách đưa). */
  cash?: { received: number; change: number };
  /** In lại: thêm dòng "BẢN IN LẠI". */
  reprint?: boolean;
  /** Ảnh VietQR (data URL) in ở cuối hoá đơn — khách quét ngay trên giấy (xem receiptQr). */
  qrDataUrl?: string;
  /** Thông tin chủ shop chọn in (Cài đặt máy in); thiếu khoá nào = in. */
  show?: Partial<ReceiptShow>;
  /** Tên gọi theo loại hình cửa hàng (ShopTypePreset): "Bàn" / "Ghế" / "Phòng", "món" / "dịch vụ" / "sản phẩm". */
  seatLabel?: string;
  itemLabel?: string;
}

/** Các khối thông tin trên hoá đơn chủ shop bật / tắt được. Mã đơn, danh sách món, tổng tiền luôn in. */
export interface ReceiptShow {
  shopName: boolean;
  address: boolean;
  phone: boolean;
  table: boolean;
  time: boolean;
  staff: boolean;
  customer: boolean;
  options: boolean;
  serialWarranty: boolean;
  cashDetail: boolean;
  wifi: boolean;
  footer: boolean;
}

export const RECEIPT_SHOW_DEFAULTS: ReceiptShow = {
  shopName: true,
  address: true,
  phone: true,
  table: true,
  time: true,
  staff: true,
  customer: true,
  options: true,
  serialWarranty: true,
  cashDetail: true,
  wifi: true,
  footer: true,
};

/** Nhãn ô chọn ở Cài đặt, theo thứ tự trên giấy. */
export const RECEIPT_SHOW_LABELS: { key: keyof ReceiptShow; label: string }[] = [
  { key: 'shopName', label: 'Tên cửa hàng' },
  { key: 'address', label: 'Địa chỉ' },
  { key: 'phone', label: 'Số điện thoại cửa hàng' },
  { key: 'table', label: 'Bàn / phòng' },
  { key: 'time', label: 'Thời gian' },
  { key: 'staff', label: 'Thu ngân' },
  { key: 'customer', label: 'Khách hàng (tên, SĐT)' },
  { key: 'options', label: 'Tuỳ chọn món (size, topping)' },
  { key: 'serialWarranty', label: 'Serial & bảo hành' },
  { key: 'cashDetail', label: 'Khách đưa / tiền thừa' },
  { key: 'wifi', label: 'Wifi & mật khẩu' },
  { key: 'footer', label: 'Lời chào cuối hoá đơn' },
];

/** Làm sạch cài đặt lưu trong máy: chỉ nhận true / false, khoá lạ bỏ qua, thiếu thì mặc định in. */
export function cleanReceiptShow(raw: unknown): ReceiptShow {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...RECEIPT_SHOW_DEFAULTS };
  for (const k of Object.keys(out) as (keyof ReceiptShow)[]) if (typeof src[k] === 'boolean') out[k] = src[k] as boolean;
  return out;
}

/** Đơn còn phải thu: chờ chuyển khoản, hoặc phiếu tạm tính của bàn đang phục vụ. */
const isUnpaid = (status: string) => status === 'pending_payment' || status === 'draft';

/**
 * Nội dung VietQR in trên hoá đơn theo cài đặt — null = không in (tắt, chưa có tài khoản, đơn huỷ, 0 đồng).
 * Đơn còn phải thu: kèm số tiền + mã đơn (webhook ngân hàng tự khớp). Đã thanh toán: chỉ số tài khoản.
 */
export function receiptQr(detail: OrderDetail, shop: ShopSettings, mode: ReceiptQrMode): string | null {
  const { order } = detail;
  if (mode === 'off' || !shop.bankBin || !shop.bankAccountNo) return null;
  if (order.status === 'cancelled' || order.status === 'refunded') return null;
  try {
    if (isUnpaid(order.status)) {
      const amount = order.total - order.paidAmount;
      if (amount <= 0) return null;
      return buildVietQr({ bankBin: shop.bankBin, accountNo: shop.bankAccountNo, amount, description: order.code });
    }
    return mode === 'always' ? buildVietQr({ bankBin: shop.bankBin, accountNo: shop.bankAccountNo }) : null;
  } catch {
    return null; // tài khoản sai định dạng — vẫn in hoá đơn, bỏ QR
  }
}

/** Vùng in thực tế: giấy 80mm in được ~72mm, giấy 58mm ~48mm. */
const PRINTABLE_MM: Record<PaperWidth, number> = { 80: 72, 58: 48 };

const PAYMENT_LABEL: Record<string, string> = { cash: 'Tiền mặt', vietqr: 'Chuyển khoản', card: 'Thẻ' };

const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n);

const pad = (n: number) => String(n).padStart(2, '0');
const date = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const dateTime = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${date(d)}`;
};

function warrantyUntil(fromIso: string, months: number): string {
  const d = new Date(fromIso);
  d.setMonth(d.getMonth() + months);
  return date(d);
}

/** Tên sản phẩm, tên khách… do người dùng nhập — luôn escape trước khi ghép vào HTML. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function receiptHtml(detail: OrderDetail, shop: ShopSettings, opts: ReceiptOptions): string {
  const { order, items, payments, customer, staffName, tableName, loyalty, voucher } = detail;
  const e = escapeHtml;
  const width = PRINTABLE_MM[opts.paperWidth];
  const small = opts.paperWidth === 58;
  const soldAt = order.paidAt ?? order.createdAt;
  const confirmed = payments.filter((p) => p.status === 'confirmed');
  const show = cleanReceiptShow(opts.show);
  const hasWarranty = show.serialWarranty && items.some((i) => i.warrantyMonths > 0);
  const seatLabel = opts.seatLabel ?? 'Bàn';
  const itemLabel = opts.itemLabel ?? 'món';

  const rows = items
    .map((i) => {
      const meta = [
        show.options && i.options.length > 0 && `+ ${e(optionsLabel(i.options))}`,
        show.options && i.note && `* ${e(i.note)}`,
        show.serialWarranty && i.serialNumber && `S/N: ${e(i.serialNumber)}`,
        show.serialWarranty && i.warrantyMonths > 0 && `BH ${i.warrantyMonths} tháng (đến ${warrantyUntil(soldAt, i.warrantyMonths)})`,
        i.discount > 0 && `Giảm -${vnd(i.discount)}`,
      ].filter(Boolean);
      return `
      <tr>
        <td class="name">${e(i.productName)}</td>
        <td class="r">${i.qty}</td>
        <td class="r">${vnd(i.unitPrice)}</td>
        <td class="r">${vnd(i.lineTotal)}</td>
      </tr>
      ${meta.length ? `<tr class="meta"><td colspan="4">${meta.join('<br>')}</td></tr>` : ''}`;
    })
    .join('');

  // QR ở cuối hoá đơn: còn phải thu → kèm số tiền + nội dung; đã thanh toán → chỉ tài khoản của quán
  const qrBlock = !opts.qrDataUrl
    ? ''
    : isUnpaid(order.status)
      ? `<div class="c qr"><img src="${opts.qrDataUrl}" alt="VietQR"><div>Quét mã bằng app ngân hàng để thanh toán</div><div class="b">${vnd(order.total - order.paidAmount)} đ · ND: ${e(order.code)}</div></div>`
      : `<div class="c qr"><img src="${opts.qrDataUrl}" alt="VietQR"><div>Quét mã để chuyển khoản cho quán</div>${shop.bankAccountName ? `<div class="b">${e(shop.bankAccountName)}</div>` : ''}<div>STK ${e(shop.bankAccountNo)}</div></div>`;

  // Wifi cho khách: dòng nào để trống ở Cài đặt thì không in dòng đó
  const wifiName = shop.wifiName?.trim();
  const wifiPassword = shop.wifiPassword?.trim();
  const wifiBlock =
    show.wifi && (wifiName || wifiPassword)
      ? `<div class="c wifi">${wifiName ? `<div>Wifi: <b>${e(wifiName)}</b></div>` : ''}${wifiPassword ? `<div>Mật khẩu: <b>${e(wifiPassword)}</b></div>` : ''}</div>`
      : '';

  // Khối thông tin đơn: tắt hết thì bỏ luôn bảng + một đường kẻ
  const infoRows = [
    show.table && tableName && `<tr><td>${e(seatLabel)}</td><td class="b">${e(tableName)}</td></tr>`,
    show.time && `<tr><td>Thời gian</td><td>${dateTime(soldAt)}</td></tr>`,
    show.staff && staffName && `<tr><td>Thu ngân</td><td>${e(staffName)}</td></tr>`,
    show.customer && `<tr><td>Khách hàng</td><td>${customer ? e(customer.name) : 'Khách lẻ'}</td></tr>`,
    show.customer && customer?.phone && `<tr><td>SĐT</td><td>${e(customer.phone)}</td></tr>`,
  ].filter(Boolean);
  // Khách thân thiết: điểm cộng của đơn + điểm đang có (đơn chưa thanh toán thì chưa cộng)
  const pointsBlock =
    show.customer && loyalty && (loyalty.earned || loyalty.redeemed)
      ? `<table class="kv">${loyalty.earned ? `<tr><td>Điểm tích luỹ</td><td>+${vnd(loyalty.earned)}</td></tr>` : ''}<tr><td>Điểm hiện có</td><td class="b">${vnd(loyalty.balance)}</td></tr></table>`
      : '';
  const infoBlock = infoRows.length ? `<hr>\n  <table class="kv">${infoRows.join('')}</table>` : '';

  const statusNote =
    order.status === 'pending_payment'
      ? '<div class="stamp">CHƯA THANH TOÁN</div>'
      : order.status === 'cancelled'
        ? '<div class="stamp">ĐƠN ĐÃ HUỶ</div>'
        : order.status === 'draft'
          ? '<div class="stamp">PHIẾU TẠM TÍNH — CHƯA THANH TOÁN</div>'
          : '';

  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>${e(order.code)}</title>
<style>
  @page { margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 2mm 0 6mm; width: ${width}mm; font-family: Arial, Tahoma, sans-serif;
         font-size: ${small ? 11 : 12.5}px; line-height: 1.35; color: #000; }
  .c { text-align: center; } .r { text-align: right; } .b { font-weight: 700; }
  .shop { font-size: ${small ? 15 : 18}px; font-weight: 700; text-transform: uppercase; }
  .title { margin: 6px 0 2px; font-size: ${small ? 14 : 16}px; font-weight: 700; }
  .stamp { margin: 4px 0; padding: 2px; border: 2px solid #000; text-align: center; font-weight: 700; }
  hr { border: 0; border-top: 1px dashed #000; margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 0; vertical-align: top; }
  /* Bảng món chia cột: Tên món | SL | ĐG | T.Tiền — tên dài tự xuống dòng trong cột của nó */
  .items { table-layout: fixed; }
  .items .c-qty { width: ${small ? 10 : 9}%; } .items .c-price { width: ${small ? 25 : 22}%; } .items .c-total { width: ${small ? 27 : 24}%; }
  .items th { font-weight: 400; text-align: left; padding-bottom: 3px; border-bottom: 1px dashed #000; }
  .items th.r { text-align: right; }
  .items td { padding-top: 4px; }
  .items td.r { white-space: nowrap; }
  .items .name { padding-right: 4px; overflow-wrap: anywhere; }
  .items .meta td { padding-top: 0; font-size: 0.88em; }
  .kv td:last-child { text-align: right; white-space: nowrap; }
  .kv .sub td { font-size: 0.9em; }
  .total td { font-size: 1.3em; font-weight: 700; padding-top: 3px; }
  .foot { margin-top: 8px; text-align: center; font-style: italic; }
  .qr { margin: 6px 0; }
  .wifi { margin-top: 6px; }
  .qr img { display: block; width: ${small ? 34 : 42}mm; height: auto; margin: 0 auto 4px; image-rendering: pixelated; }
</style></head>
<body>
  <div class="c">
    ${show.shopName && shop.shopName ? `<div class="shop">${e(shop.shopName)}</div>` : ''}
    ${show.address && shop.address ? `<div>${e(shop.address)}</div>` : ''}
    ${show.phone && shop.phone ? `<div>ĐT: ${e(shop.phone)}</div>` : ''}
    <div class="title">HOÁ ĐƠN BÁN HÀNG</div>
    <div class="b">${e(order.code)}</div>
    ${opts.reprint ? '<div>(Bản in lại)</div>' : ''}
  </div>
  ${statusNote}
  ${infoBlock}
  <hr>
  <table class="items">
    <colgroup><col><col class="c-qty"><col class="c-price"><col class="c-total"></colgroup>
    <thead><tr><th>Tên ${e(itemLabel)}</th><th class="r">SL</th><th class="r">ĐG</th><th class="r">T.Tiền</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <hr>
  <table class="kv">
    <tr><td>Tạm tính</td><td>${vnd(order.subtotal)}</td></tr>
    ${order.discount ? `<tr><td>Giảm giá</td><td>-${vnd(order.discount)}</td></tr>` : ''}
    ${voucher ? `<tr class="sub"><td>&nbsp;· Voucher ${e(voucher.code)}</td><td>-${vnd(voucher.amount)}</td></tr>` : ''}
    ${loyalty?.redeemed ? `<tr class="sub"><td>&nbsp;· Đổi ${loyalty.redeemed} điểm</td><td>-${vnd(loyalty.redeemAmount)}</td></tr>` : ''}
    <tr class="total"><td>TỔNG CỘNG</td><td>${vnd(order.total)} đ</td></tr>
    ${confirmed.map((p) => `<tr><td>${PAYMENT_LABEL[p.method] ?? p.method}</td><td>${vnd(p.amount)}</td></tr>`).join('')}
    ${show.cashDetail && opts.cash ? `<tr><td>Khách đưa</td><td>${vnd(opts.cash.received)}</td></tr><tr><td>Tiền thừa</td><td>${vnd(opts.cash.change)}</td></tr>` : ''}
  </table>
  ${pointsBlock}
  <hr>
  ${hasWarranty ? '<div class="c">Vui lòng giữ hoá đơn để được bảo hành.<br>Bảo hành theo số serial in trên hoá đơn.</div>' : ''}
  ${qrBlock}
  ${wifiBlock}
  ${show.footer && shop.receiptFooter ? `<div class="foot">${e(shop.receiptFooter)}</div>` : ''}
</body></html>`;
}

/** Trang in thử: kiểm tra khổ giấy và tiếng Việt có dấu. */
export function testPageHtml(shop: ShopSettings, paperWidth: PaperWidth, printerName: string): string {
  const e = escapeHtml;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>
  @page { margin: 0; } body { margin: 0; padding: 2mm 0 6mm; width: ${PRINTABLE_MM[paperWidth]}mm; font-family: Arial, sans-serif; font-size: 12.5px; }
  .c { text-align: center; } .ruler { border: 1px solid #000; height: 8px; margin: 6px 0; }
  </style></head><body><div class="c">
  <b style="font-size:16px">IN THỬ</b><br>${e(shop.shopName || BRAND.name)}<br>${e(printerName)} · khổ ${paperWidth}mm
  <div class="ruler"></div>
  Tiếng Việt: ăâđêôơư ĂÂĐÊÔƠƯ<br>Hoá đơn · Bảo hành · Cảm ơn quý khách!<br>
  0123456789 · 1.234.567 đ
  <div class="ruler"></div>
  Khung đen phải nằm trọn trong giấy.
  </div></body></html>`;
}

/** Thẻ thành viên in ra máy in hoá đơn: tên shop, tên khách, hạng, mã thẻ + QR (quét ở quầy để chọn khách). */
export function memberCardHtml(card: { shopName: string; name: string; phone: string | null; tier: string | null; code: string; points: number | null; qrDataUrl: string }, paperWidth: PaperWidth): string {
  const e = escapeHtml;
  const small = paperWidth === 58;
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>The-${e(card.code)}</title>
<style>
  @page { margin: 0; }
  body { margin: 0; padding: 2mm 0 6mm; width: ${PRINTABLE_MM[paperWidth]}mm; font-family: Arial, Tahoma, sans-serif; font-size: ${small ? 11 : 12.5}px; color: #000; text-align: center; }
  .card { border: 2px solid #000; border-radius: 3mm; padding: 3mm 2mm; }
  .shop { font-size: ${small ? 14 : 16}px; font-weight: 700; text-transform: uppercase; }
  .title { margin: 2px 0 6px; letter-spacing: 1px; }
  .name { font-size: ${small ? 15 : 18}px; font-weight: 700; margin-top: 4px; }
  .tier { display: inline-block; margin-top: 3px; padding: 1px 8px; border: 1px solid #000; border-radius: 8px; font-weight: 700; }
  img { display: block; width: ${small ? 30 : 36}mm; height: auto; margin: 6px auto 2px; image-rendering: pixelated; }
  .code { font-family: 'Courier New', monospace; font-size: ${small ? 13 : 15}px; font-weight: 700; letter-spacing: 1px; }
  .note { margin-top: 6px; font-size: 0.9em; }
</style></head>
<body>
  <div class="card">
    ${card.shopName ? `<div class="shop">${e(card.shopName)}</div>` : ''}
    <div class="title">THẺ THÀNH VIÊN</div>
    <div class="name">${e(card.name)}</div>
    ${card.phone ? `<div>${e(card.phone)}</div>` : ''}
    ${card.tier ? `<div class="tier">${e(card.tier)}</div>` : ''}
    <img src="${card.qrDataUrl}" alt="QR thẻ thành viên">
    <div class="code">${e(card.code.replace(/^TV(\d{4})(\d{4})(\d{2})$/, 'TV $1 $2 $3'))}</div>
    ${card.points !== null ? `<div>Điểm hiện có: <b>${vnd(card.points)}</b></div>` : ''}
    <div class="note">Đưa mã này khi thanh toán để tích điểm</div>
  </div>
</body></html>`;
}

/** Phiếu voucher in ra máy in hoá đơn (nhiều phiếu nối tiếp, có đường cắt): tên chương trình, mức giảm, mã + QR, điều kiện. */
export function voucherSlipsHtml(shopName: string, slips: { voucher: Voucher; qrDataUrl: string }[], paperWidth: PaperWidth): string {
  const e = escapeHtml;
  const small = paperWidth === 58;
  const day = (d: string) => d.split('-').reverse().join('/');
  const body = slips
    .map(({ voucher: v, qrDataUrl }) => {
      const value = v.kind === 'percent' ? `GIẢM ${v.value}%` : `GIẢM ${vnd(v.value)}đ`;
      const terms = [
        v.kind === 'percent' && v.maxDiscount > 0 && `Giảm tối đa ${vnd(v.maxDiscount)}đ`,
        v.minOrder > 0 && `Áp dụng cho đơn từ ${vnd(v.minOrder)}đ`,
        v.startsOn && v.endsOn ? `Từ ${day(v.startsOn)} đến hết ${day(v.endsOn)}` : v.endsOn ? `Hạn dùng: hết ngày ${day(v.endsOn)}` : v.startsOn ? `Áp dụng từ ${day(v.startsOn)}` : null,
        v.customerName && `Dành cho: ${e(v.customerName)}`,
        v.usageLimit === 1 ? 'Mỗi mã dùng 1 lần' : v.usageLimit > 1 ? `Dùng tối đa ${v.usageLimit} lần` : null,
      ].filter(Boolean);
      return `<div class="slip">
    ${shopName ? `<div class="shop">${e(shopName)}</div>` : ''}
    <div class="title">PHIẾU GIẢM GIÁ</div>
    <div class="name">${e(v.name)}</div>
    <div class="value">${value}</div>
    <img src="${qrDataUrl}" alt="QR voucher">
    <div class="code">${e(v.code)}</div>
    ${terms.length ? `<div class="terms">${terms.join('<br>')}</div>` : ''}
    <div class="note">Đưa mã này cho thu ngân khi thanh toán</div>
  </div>`;
    })
    .join('\n  <div class="cut">- - - - - - - - cắt - - - - - - - -</div>\n  ');
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>Voucher-${slips.length}</title>
<style>
  @page { margin: 0; }
  body { margin: 0; padding: 2mm 0 6mm; width: ${PRINTABLE_MM[paperWidth]}mm; font-family: Arial, Tahoma, sans-serif; font-size: ${small ? 11 : 12.5}px; color: #000; text-align: center; }
  .slip { border: 2px dashed #000; border-radius: 3mm; padding: 3mm 2mm; }
  .shop { font-size: ${small ? 14 : 16}px; font-weight: 700; text-transform: uppercase; }
  .title { margin-top: 2px; letter-spacing: 1px; }
  .name { margin-top: 4px; font-weight: 700; }
  .value { margin: 4px 0; font-size: ${small ? 20 : 24}px; font-weight: 700; }
  img { display: block; width: ${small ? 26 : 32}mm; height: auto; margin: 4px auto 2px; image-rendering: pixelated; }
  .code { font-family: 'Courier New', monospace; font-size: ${small ? 15 : 18}px; font-weight: 700; letter-spacing: 1px; }
  .terms { margin-top: 5px; font-size: 0.92em; }
  .note { margin-top: 5px; font-style: italic; font-size: 0.9em; }
  .cut { margin: 4mm 0; font-size: 10px; }
</style></head>
<body>
  ${body}
</body></html>`;
}
