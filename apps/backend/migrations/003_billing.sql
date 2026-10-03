-- 003: Hoá đơn cước & thu tiền (docs/ADMIN_PLAN.md mục 4.4, 5.4).
-- Hoá đơn INV… là chứng từ nội bộ, KHÔNG phải hoá đơn GTGT.

CREATE SEQUENCE invoice_seq;

CREATE TABLE invoices (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- INV + yyMM + 5 số, vd INV261000001 — là nội dung chuyển khoản VietQR
  code        TEXT NOT NULL UNIQUE CHECK (code ~ '^INV[0-9]{9}$'),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'void')),
  source      TEXT NOT NULL CHECK (source IN ('admin', 'auto', 'pos')),
  subtotal    BIGINT NOT NULL CHECK (subtotal >= 0),
  discount    BIGINT NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount <= subtotal),
  total       BIGINT NOT NULL CHECK (total = subtotal - discount),
  paid_amount BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date    TIMESTAMPTZ NOT NULL,
  paid_at     TIMESTAMPTZ,
  note        TEXT,
  created_by  UUID REFERENCES admin_users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX invoices_tenant_idx ON invoices(tenant_id, created_at DESC);
CREATE INDEX invoices_open_idx ON invoices(status, due_date) WHERE status = 'open';
CREATE TRIGGER invoices_updated BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE invoice_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id    UUID NOT NULL REFERENCES invoices(id),
  type          TEXT NOT NULL CHECK (type IN ('subscription', 'device_sale', 'service', 'other')),
  description   TEXT NOT NULL,
  qty           INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_price    BIGINT NOT NULL CHECK (unit_price >= 0),
  amount        BIGINT NOT NULL CHECK (amount = qty * unit_price),
  -- Dòng gói cước: thanh toán đủ thì áp gói này cho shop
  plan_id       UUID REFERENCES plans(id),
  billing_cycle TEXT CHECK (billing_cycle IN ('monthly', 'semiannual', 'yearly')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (type <> 'subscription' OR (plan_id IS NOT NULL AND billing_cycle IS NOT NULL))
);
CREATE INDEX invoice_items_invoice_idx ON invoice_items(invoice_id);

-- Mọi giao dịch ngân hàng nhận qua webhook, kể cả không khớp — để đối soát.
CREATE TABLE bank_transactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider       TEXT NOT NULL,
  txn_id         TEXT NOT NULL,
  amount         BIGINT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  account_number TEXT,
  transacted_at  TIMESTAMPTZ NOT NULL,
  matched_type   TEXT NOT NULL DEFAULT 'none' CHECK (matched_type IN ('invoice', 'pos_order', 'none', 'ignored')),
  matched_id     TEXT,
  raw            JSONB NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, txn_id)  -- webhook gửi lại cùng giao dịch → không ghi nhận hai lần
);
CREATE INDEX bank_transactions_unmatched_idx ON bank_transactions(created_at DESC) WHERE matched_type = 'none';

CREATE TABLE billing_payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id          UUID NOT NULL REFERENCES invoices(id),
  method              TEXT NOT NULL CHECK (method IN ('vietqr', 'cash', 'bank_manual')),
  amount              BIGINT NOT NULL CHECK (amount > 0),
  bank_transaction_id UUID UNIQUE REFERENCES bank_transactions(id),
  received_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by         UUID REFERENCES admin_users(id),
  note                TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX billing_payments_invoice_idx ON billing_payments(invoice_id);

GRANT SELECT, INSERT, UPDATE ON invoices, bank_transactions TO :app_user;
GRANT SELECT, INSERT ON invoice_items, billing_payments TO :app_user;
GRANT USAGE ON SEQUENCE invoice_seq TO :app_user;
