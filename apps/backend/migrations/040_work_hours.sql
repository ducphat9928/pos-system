-- 040: Giờ làm của shop + ca tăng ca (OT).
-- Chủ shop đặt giờ bắt đầu / kết thúc: ca thường chỉ tính công trong khung giờ này (đến sớm / về muộn không tính).
-- Làm thêm giờ hoặc bù công quên chấm: chủ shop nhập tay; ca kind = 'overtime' tính đủ thời gian, trả theo ot_percent.

CREATE TABLE payroll_settings (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  work_start  TIME,                                       -- null = chưa đặt → tính đủ thời gian ca
  work_end    TIME,                                       -- ≤ work_start = qua đêm
  ot_percent  INT NOT NULL DEFAULT 100 CHECK (ot_percent BETWEEN 100 AND 400),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((work_start IS NULL) = (work_end IS NULL)),
  CHECK (work_start IS NULL OR work_start <> work_end)
);
CREATE TRIGGER payroll_settings_updated BEFORE UPDATE ON payroll_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE attendance ADD COLUMN kind TEXT NOT NULL DEFAULT 'regular' CHECK (kind IN ('regular', 'overtime'));

ALTER TABLE payroll_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payroll_settings TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT, UPDATE, DELETE ON payroll_settings TO :app_user;
