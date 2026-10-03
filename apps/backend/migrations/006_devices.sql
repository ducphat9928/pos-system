-- 006: Kho thiết bị phần cứng & bảo hành (ADMIN_PLAN mục 4.3, 5.5, 11.3 — chỉ bán đứt).
-- Vòng đời một máy:
--   in_stock ──bán──► installed ──bảo hành──► repairing ──trả máy──► installed
--   in_stock ──cho mượn khi shop đang bảo hành──► installed (ownership = loan) ──thu lại──► in_stock
--   in_stock / máy lỗi ──► returned (trả nhà phân phối) | retired (thanh lý)

CREATE TABLE device_models (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type            TEXT NOT NULL CHECK (type IN ('printer_k80', 'printer_label', 'scanner', 'cash_drawer', 'pos_pc', 'display', 'iot', 'other')),
  brand           TEXT NOT NULL,
  model           TEXT NOT NULL,
  cost_price      BIGINT NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  sale_price      BIGINT NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  warranty_months INT NOT NULL DEFAULT 12 CHECK (warranty_months BETWEEN 0 AND 120),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand, model)
);
CREATE TRIGGER device_models_updated BEFORE UPDATE ON device_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE devices (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id       UUID NOT NULL REFERENCES device_models(id),
  serial         TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'installed', 'repairing', 'returned', 'retired')),
  ownership      TEXT NOT NULL DEFAULT 'stock' CHECK (ownership IN ('stock', 'sold', 'loan')),
  tenant_id      UUID REFERENCES tenants(id),
  cost_price     BIGINT NOT NULL DEFAULT 0,
  sold_price     BIGINT,
  invoice_id     UUID REFERENCES invoices(id),
  sold_at        TIMESTAMPTZ,
  warranty_until TIMESTAMPTZ,
  -- Máy cho mượn: đang thay cho máy nào của shop
  loan_for_id    UUID REFERENCES devices(id),
  repair_since   TIMESTAMPTZ,
  note           TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((ownership = 'stock') = (tenant_id IS NULL))
);
CREATE INDEX devices_tenant_idx ON devices(tenant_id) WHERE tenant_id IS NOT NULL;
CREATE INDEX devices_status_idx ON devices(status);
CREATE TRIGGER devices_updated BEFORE UPDATE ON devices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE device_events (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id  UUID NOT NULL REFERENCES devices(id),
  tenant_id  UUID REFERENCES tenants(id),
  type       TEXT NOT NULL CHECK (type IN ('stocked', 'sold', 'warranty_in', 'warranty_out', 'loaned', 'loan_returned', 'returned', 'retired', 'note')),
  note       TEXT,
  data       JSONB NOT NULL DEFAULT '{}',
  actor_id   UUID REFERENCES admin_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX device_events_device_idx ON device_events(device_id, created_at DESC);

-- Cổng chủ shop (bước H) đọc thiết bị của shop mình qua withTenant; máy trong kho (tenant_id NULL) chỉ Admin thấy.
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON devices TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (current_setting('app.is_admin', true) = 'on');
ALTER TABLE device_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON device_events TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT, UPDATE ON device_models, devices TO :app_user;
GRANT SELECT, INSERT ON device_events TO :app_user;
