-- 005: Webhook ngân hàng của từng shop → tự xác nhận đơn chuyển khoản trên máy POS + loa đọc tiền (bước F).
-- Shop tự đăng ký SePay cho tài khoản nhận tiền bán hàng của mình, đặt webhook về /webhooks/sepay/shop
-- với API key riêng do Admin cấp → backend biết giao dịch thuộc shop nào qua key.

-- Tra theo key trước khi biết shop (giống activation_codes) → không bật RLS; chỉ lưu SHA-256 của key.
CREATE TABLE tenant_bank_webhooks (
  tenant_id     UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL DEFAULT 'sepay' CHECK (provider IN ('sepay')),
  key_hash      TEXT NOT NULL UNIQUE,
  key_hint      TEXT NOT NULL,          -- 4 ký tự cuối, để Admin nhận ra key nào đang dùng
  created_by    UUID REFERENCES admin_users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_event_at TIMESTAMPTZ
);

-- Tiền vào tài khoản bán hàng của shop. id tăng dần = con trỏ để máy POS lấy phần mới.
CREATE TABLE pos_bank_events (
  id             BIGSERIAL PRIMARY KEY,
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider       TEXT NOT NULL,
  txn_id         TEXT NOT NULL,
  amount         BIGINT NOT NULL CHECK (amount > 0),
  description    TEXT NOT NULL DEFAULT '',
  account_number TEXT,
  order_code     TEXT,                  -- HD… tìm thấy trong nội dung chuyển khoản
  transacted_at  TIMESTAMPTZ NOT NULL,
  raw            JSONB NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider, txn_id)  -- webhook gửi lại cùng giao dịch → một dòng
);
CREATE INDEX pos_bank_events_tenant_idx ON pos_bank_events(tenant_id, id);

ALTER TABLE pos_bank_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pos_bank_events TO :app_user
  USING (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR current_setting('app.is_admin', true) = 'on'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR current_setting('app.is_admin', true) = 'on'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_bank_webhooks TO :app_user;
GRANT SELECT, INSERT ON pos_bank_events TO :app_user;
GRANT USAGE ON SEQUENCE pos_bank_events_id_seq TO :app_user;
