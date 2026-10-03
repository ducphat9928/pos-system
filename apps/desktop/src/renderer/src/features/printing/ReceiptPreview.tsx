import { useEffect, useRef, useState } from 'react';
import './printing.css';

interface Props {
  html: string;
  paperWidth: 80 | 58;
}

const MM_TO_PX = 96 / 25.4;

/** Xem trước hoá đơn như trên giấy in nhiệt (iframe sandbox: không chạy script). */
export function ReceiptPreview({ html, paperWidth }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(400);
  const widthPx = Math.round(paperWidth * MM_TO_PX);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const fit = () => {
      const doc = frame.contentDocument;
      if (doc?.body) setHeight(doc.documentElement.scrollHeight);
    };
    frame.addEventListener('load', fit);
    return () => frame.removeEventListener('load', fit);
  }, [html]);

  return (
    <div className="receipt-paper" style={{ width: widthPx }}>
      {/* allow-same-origin chỉ để đọc chiều cao nội dung; không có allow-scripts. */}
      <iframe ref={ref} title="Xem trước hoá đơn" sandbox="allow-same-origin" srcDoc={html} style={{ width: widthPx, height }} />
    </div>
  );
}
