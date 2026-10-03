import { Alert, Button, Card, Stack } from '@pos/ui';
import { startZaloLink, startZaloLogin, unlinkZalo } from '@/app/auth/zalo/actions';
import type { WebZaloApp, ZaloLink } from '@/lib/zalo';

/** Biểu tượng chữ "Z" màu Zalo (không dùng logo thương hiệu). */
function ZaloMark() {
  return (
    <span aria-hidden className="zalo-mark">
      Z
    </span>
  );
}

/** Nút "Đăng nhập bằng Zalo" trên trang đăng nhập (chỉ hiện khi Admin đã bật cho ứng dụng này). */
export function ZaloLoginButton({ app, label = 'Đăng nhập bằng Zalo' }: { app: WebZaloApp; label?: string }) {
  return (
    <form action={startZaloLogin.bind(null, app)}>
      <Button type="submit" variant="secondary" size="lg" block className="zalo-btn">
        <ZaloMark />
        {label}
      </Button>
    </form>
  );
}

/** Báo kết quả quay về từ Zalo (?zalo_error= / ?zalo_linked= / ?zalo_unlinked=). */
export function ZaloNotice({ params }: { params: { zalo_error?: string; zalo_linked?: string; zalo_unlinked?: string } }) {
  if (params.zalo_error) return <Alert>{params.zalo_error}</Alert>;
  if (params.zalo_linked) return <Alert tone="success">Đã liên kết Zalo — lần sau bấm “Đăng nhập bằng Zalo” là vào được.</Alert>;
  if (params.zalo_unlinked) return <Alert tone="info">Đã gỡ liên kết Zalo.</Alert>;
  return null;
}

/** Thẻ liên kết Zalo của người đang đăng nhập. `next` = trang hiện tại (quay về sau khi liên kết). */
export function ZaloLinkCard({ app, link, next }: { app: WebZaloApp; link: ZaloLink; next: string }) {
  return (
    <Card title="Đăng nhập bằng Zalo" description="Liên kết một lần, sau đó đăng nhập chỉ cần bấm nút Zalo — không phải nhớ mật khẩu.">
      <Stack gap={10}>
        {link.linked ? (
          <>
            <div>
              Đã liên kết với Zalo <b>{link.name ?? ''}</b>
            </div>
            <form action={unlinkZalo.bind(null, app, next)}>
              <Button type="submit" variant="danger-ghost" size="sm">
                Gỡ liên kết
              </Button>
            </form>
          </>
        ) : (
          <form action={startZaloLink.bind(null, app, next)}>
            <Button type="submit" variant="secondary" className="zalo-btn">
              <ZaloMark />
              Liên kết Zalo
            </Button>
          </form>
        )}
      </Stack>
    </Card>
  );
}
