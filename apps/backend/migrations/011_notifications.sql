-- 011: Hàng đợi tin nhắn tới chủ shop (Zalo ZNS / SMS) — nhắc gia hạn, cảm ơn thanh toán, báo quá hạn.
-- dedupe_key chống gửi trùng khi job chạy lại (vd "paid:<invoice_id>").

CREATE TABLE notifications (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel      TEXT NOT NULL DEFAULT 'zns' CHECK (channel IN ('zns', 'sms')),
  template     TEXT NOT NULL CHECK (template IN ('renewal_reminder', 'payment_thanks', 'overdue')),
  phone        TEXT,
  params       JSONB NOT NULL DEFAULT '{}',
  preview      TEXT NOT NULL,              -- nội dung đọc được (Admin xem, dùng làm SMS sau này)
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  attempts     INT NOT NULL DEFAULT 0,
  error        TEXT,
  provider_msg_id TEXT,
  dedupe_key   TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at      TIMESTAMPTZ
);
CREATE INDEX notifications_queue_idx ON notifications(created_at) WHERE status = 'queued';
CREATE INDEX notifications_tenant_idx ON notifications(tenant_id, created_at DESC);

-- Token tích hợp bên ngoài (Zalo OA: access token ~25 giờ, refresh token xoay vòng mỗi lần dùng).
CREATE TABLE integration_tokens (
  name          TEXT PRIMARY KEY,
  access_token  TEXT,
  refresh_token TEXT NOT NULL,
  expires_at    TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON notifications, integration_tokens TO :app_user;
