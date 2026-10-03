-- 021: Khách quét QR tại bàn để gọi món (bước I1+).

-- Mã QR của từng bàn: token ngẫu nhiên in trong mã QR (trang công khai /order/<token>).
-- KHÔNG bật RLS: trang công khai phải tra được token khi chưa biết shop (như activation_codes) —
-- mọi truy vấn khác luôn lọc tenant_id lấy từ license.
CREATE TABLE qr_tables (
  token      TEXT PRIMARY KEY CHECK (length(token) >= 20),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  table_id   TEXT NOT NULL,              -- id bàn (dining_tables) trên máy POS
  table_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, table_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON qr_tables TO :app_user;

-- Yêu cầu gọi món từ điện thoại khách: máy POS nhận (món vào đơn của bàn) hoặc từ chối.
CREATE TABLE qr_requests (
  id          BIGSERIAL PRIMARY KEY,
  public_id   TEXT NOT NULL UNIQUE,       -- mã ngẫu nhiên để điện thoại khách xem trạng thái
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  table_id    TEXT NOT NULL,
  table_name  TEXT NOT NULL,
  items       JSONB NOT NULL,             -- [{productId, name, qty, unitPrice, note}] — giá tính ở máy chủ
  total       BIGINT NOT NULL,
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected', 'expired')),
  reason      TEXT,
  handled_by  TEXT,                       -- device_id máy POS đã xử lý
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at  TIMESTAMPTZ
);
CREATE INDEX qr_requests_open_idx ON qr_requests(tenant_id, status, id);
CREATE INDEX qr_requests_table_idx ON qr_requests(tenant_id, table_id, created_at);

ALTER TABLE qr_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON qr_requests TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
GRANT SELECT, INSERT, UPDATE ON qr_requests TO :app_user;
GRANT USAGE ON SEQUENCE qr_requests_id_seq TO :app_user;

-- Gói F&B đã tạo từ trước: bật gọi món QR (Admin vẫn tắt được ở trang Gói cước).
UPDATE plans SET features = features || '{"qrOrder": true}'::jsonb WHERE vertical = 'fnb' AND NOT (features ? 'qrOrder');
