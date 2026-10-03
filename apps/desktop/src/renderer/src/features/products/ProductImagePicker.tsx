import { useEffect, useRef, useState } from 'react';
import { Crop, ImagePlus, Trash2 } from 'lucide-react';
import { Button } from '@pos/ui';
import { productImageUrl } from '../../lib/image';
import { ImageCropModal } from './ImageCropModal';
import './products.css';

/**
 * Chọn ảnh sản phẩm: bấm khung hoặc dán ảnh (Ctrl+V) khi khung đang chọn → cắt vuông → WebP 400×400 ngay trên máy.
 * value: undefined = giữ ảnh cũ, null = xoá, Uint8Array = ảnh mới (lưu khi bấm Lưu sản phẩm).
 */
export function ProductImagePicker({
  current,
  value,
  onChange,
  onError,
}: {
  current: string | null;
  value: Uint8Array | null | undefined;
  onChange: (v: Uint8Array | null | undefined) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  /** Ảnh gốc vừa chọn trong lần sửa này — giữ lại để "Cắt lại" không bị mờ dần. */
  const [source, setSource] = useState<Blob | null>(null);
  const [cropping, setCropping] = useState(false);

  useEffect(() => {
    if (!(value instanceof Uint8Array)) return setPreview(null);
    const url = URL.createObjectURL(new Blob([value.slice()], { type: 'image/webp' }));
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const pick = (file: Blob | null | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return onError('Chọn file ảnh (JPG, PNG, WebP…)');
    setSource(file);
    setCropping(true);
  };

  const shown = value === null ? null : (preview ?? productImageUrl(current));
  return (
    <div className="image-picker">
      <button
        type="button"
        className="image-picker__box"
        title="Bấm để chọn ảnh, hoặc dán ảnh (Ctrl+V)"
        onClick={() => input.current?.click()}
        onPaste={(e) => {
          const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
          if (item) {
            e.preventDefault();
            pick(item.getAsFile());
          }
        }}
      >
        {shown ? <img src={shown} alt="Ảnh sản phẩm" /> : <ImagePlus size={28} />}
      </button>
      <div className="image-picker__side">
        <b>Ảnh sản phẩm</b>
        <span className="muted">Giúp nhận diện nhanh khi bán. Chọn ảnh xong được cắt vuông, tự thu nhỏ (~20 KB) trước khi lưu và đồng bộ.</span>
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" icon={ImagePlus} onClick={() => input.current?.click()}>
            {shown ? 'Đổi ảnh' : 'Chọn ảnh'}
          </Button>
          {source && value instanceof Uint8Array && (
            <Button size="sm" variant="ghost" icon={Crop} onClick={() => setCropping(true)}>
              Cắt lại
            </Button>
          )}
          {shown && (
            <Button
              size="sm"
              variant="danger-ghost"
              icon={Trash2}
              onClick={() => {
                setSource(null);
                onChange(current ? null : undefined);
              }}
            >
              Bỏ ảnh
            </Button>
          )}
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      {cropping && source && (
        <ImageCropModal
          file={source}
          onCancel={() => setCropping(false)}
          onDone={(webp) => {
            setCropping(false);
            onChange(webp);
          }}
        />
      )}
    </div>
  );
}
