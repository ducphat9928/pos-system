-- 043: Thu phí dịch vụ kết nối ngân hàng + loa đọc tiền (bank/billing.ts). Admin chọn cho từng shop:
--   monthly = trọn gói mỗi tháng · per_use = mỗi giao dịch tiền vào (một dòng pos_bank_events) × đơn giá.
-- Trả sau: đầu tháng job billing tạo hoá đơn cho tháng trước. Đổi chế độ khi đã có cài đặt → áp từ tháng sau
-- (next_mode / next_from), để không tính một tháng bằng hai cách. Tách khỏi tenant_bank_webhooks vì tắt webhook là xoá dòng đó.
CREATE TABLE tenant_bank_billing (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  mode        TEXT NOT NULL CHECK (mode IN ('monthly', 'per_use')),
  monthly_fee BIGINT NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0),
  per_use_fee BIGINT NOT NULL DEFAULT 0 CHECK (per_use_fee >= 0),
  next_mode   TEXT CHECK (next_mode IN ('monthly', 'per_use')),
  next_from   DATE,                     -- ngày 1 của tháng bắt đầu áp next_mode
  updated_by  UUID REFERENCES admin_users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((next_mode IS NULL) = (next_from IS NULL))
);
CREATE TRIGGER tenant_bank_billing_updated BEFORE UPDATE ON tenant_bank_billing FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Tháng đã chốt của từng shop — job chạy lại không tạo hoá đơn trùng. invoice_id NULL = tháng đó không phát sinh tiền.
CREATE TABLE bank_addon_bills (
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month      DATE NOT NULL,             -- ngày 1 của tháng (giờ Việt Nam)
  mode       TEXT NOT NULL CHECK (mode IN ('monthly', 'per_use')),
  uses       INT NOT NULL CHECK (uses >= 0),
  unit_price BIGINT NOT NULL CHECK (unit_price >= 0),
  invoice_id UUID REFERENCES invoices(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, month)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_bank_billing TO :app_user;
GRANT SELECT, INSERT, UPDATE ON bank_addon_bills TO :app_user;
