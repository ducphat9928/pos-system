'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera } from 'lucide-react';
import { Alert, Button, Field, Input, Modal, Stack, useToast } from '@pos/ui';

const MAX_SIDE = 1600;

/** Thu nhỏ ảnh chụp điện thoại (thường 3–8 MB) còn ~200–400 KB JPEG trước khi gửi. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  // JPEG không có nền trong suốt → phủ trắng (ảnh PNG chụp màn hình)
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh'))), 'image/jpeg', 0.82));
}

export async function uploadDevicePhoto(deviceId: string, file: File, caption: string): Promise<void> {
  const blob = await shrink(file);
  const res = await fetch(`/api/devices/${deviceId}/photos?caption=${encodeURIComponent(caption)}`, {
    method: 'POST',
    headers: { 'content-type': 'image/jpeg' },
    body: blob,
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Lỗi ${res.status}`);
}

/** Nút "Chụp ảnh": nhập chú thích → chụp bằng camera (điện thoại) hoặc chọn nhiều ảnh → tải lên. */
export function PhotoUploadButton({ deviceId, size, block }: { deviceId: string; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    try {
      let i = 0;
      for (const f of Array.from(files)) {
        setBusy(`Đang tải ảnh ${++i}/${files.length}…`);
        await uploadDevicePhoto(deviceId, f, caption.trim());
      }
      toast.success(files.length > 1 ? `Đã lưu ${files.length} ảnh` : 'Đã lưu ảnh');
      setOpen(false);
      setCaption('');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <>
      <Button icon={Camera} size={size} block={block} onClick={() => setOpen(true)}>
        Chụp ảnh
      </Button>
      {open && (
        <Modal title="Ảnh lắp đặt / bảo hành" size="sm" onClose={() => !busy && setOpen(false)}>
          <Stack gap={14}>
            {error && <Alert>{error}</Alert>}
            <Field label="Chú thích (không bắt buộc)" hint="Vd: Lắp tại quầy 1, tem bảo hành, lỗi kẹt giấy">
              <Input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} />
            </Field>
            <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
            <Button variant="primary" icon={Camera} size="lg" block loading={!!busy} onClick={() => input.current?.click()}>
              {busy ?? 'Chụp / chọn ảnh'}
            </Button>
          </Stack>
        </Modal>
      )}
    </>
  );
}

/** Ảnh trong một dòng nhật ký — bấm để xem cỡ lớn. */
export function PhotoStrip({ deviceId, photos }: { deviceId: string; photos: string[] }) {
  if (!photos.length) return null;
  return (
    <div className="photo-strip">
      {photos.map((f) => (
        <a key={f} href={`/api/devices/${deviceId}/photos/${f}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh riêng tư qua route handler, không dùng next/image */}
          <img src={`/api/devices/${deviceId}/photos/${f}`} alt="Ảnh thiết bị" loading="lazy" />
        </a>
      ))}
    </div>
  );
}
