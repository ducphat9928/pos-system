-- 026: Quản lý nhân viên — chấm công & tính lương (chủ shop, gói Nâng cao / Chuyên nghiệp).
-- Nhân viên (employees) tách khỏi tài khoản đăng nhập (tenant_users): phục vụ / pha chế không cần tài khoản app
-- vẫn chấm công bằng PIN trên máy bán hàng; thu ngân có tài khoản thì gắn user_id.

-- Cờ tính năng theo gói: shop vừa / lớn (gói Pro) mới có
UPDATE plans SET features = features || '{"payroll": true}'::jsonb WHERE code IN ('retail_pro', 'fnb_pro') AND NOT (features ? 'payroll');
UPDATE plans SET features = features || '{"payroll": false}'::jsonb WHERE NOT (features ? 'payroll');

CREATE TABLE employees (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  phone         TEXT,
  position      TEXT,                                   -- chức vụ: thu ngân, pha chế, phục vụ, thợ…
  user_id       UUID REFERENCES tenant_users(id) ON DELETE SET NULL,
  -- monthly: base_salary / tháng, tính theo công; daily: rate / công; hourly: rate / giờ
  pay_type      TEXT NOT NULL DEFAULT 'monthly' CHECK (pay_type IN ('monthly', 'daily', 'hourly')),
  base_salary   BIGINT NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  rate          BIGINT NOT NULL DEFAULT 0 CHECK (rate >= 0),
  allowance     BIGINT NOT NULL DEFAULT 0 CHECK (allowance >= 0),   -- phụ cấp / tháng (có đi làm mới tính)
  standard_days NUMERIC(4, 1) NOT NULL DEFAULT 26 CHECK (standard_days > 0 AND standard_days <= 31),
  pin_hash      TEXT,                                   -- PIN chấm công 4–6 số (scrypt), null = chưa đặt
  start_date    DATE,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX employees_tenant_idx ON employees(tenant_id);
CREATE TRIGGER employees_updated BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Ca làm: vào ca → ra ca. Mỗi nhân viên chỉ một ca đang mở.
CREATE TABLE attendance (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  check_in    TIMESTAMPTZ NOT NULL,
  check_out   TIMESTAMPTZ,
  source      TEXT NOT NULL CHECK (source IN ('pos', 'manual')),
  device_name TEXT,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (check_out IS NULL OR check_out > check_in),
  CHECK (check_out IS NULL OR check_out - check_in <= interval '24 hours')
);
CREATE INDEX attendance_tenant_idx ON attendance(tenant_id, check_in);
CREATE UNIQUE INDEX attendance_open_uq ON attendance(employee_id) WHERE check_out IS NULL;

-- Thưởng / phạt / ứng lương theo tháng (month = ngày 1 của tháng)
CREATE TABLE payroll_adjustments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month       DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  kind        TEXT NOT NULL CHECK (kind IN ('bonus', 'deduction', 'advance')),
  amount      BIGINT NOT NULL CHECK (amount > 0),
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payroll_adjustments_idx ON payroll_adjustments(tenant_id, month);

-- Phiếu lương đã chốt: chụp lại số liệu lúc chốt (sửa công / mức lương sau đó không đổi phiếu)
CREATE TABLE payslips (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month       DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  data        JSONB NOT NULL,
  total       BIGINT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'paid')),
  closed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at     TIMESTAMPTZ,
  UNIQUE (employee_id, month)
);
CREATE INDEX payslips_tenant_idx ON payslips(tenant_id, month);

-- Dữ liệu theo cửa hàng → RLS (chủ shop đọc / ghi qua withTenant)
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON employees TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
ALTER TABLE payroll_adjustments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payroll_adjustments TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');
ALTER TABLE payslips ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payslips TO :app_user
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on')
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.is_admin', true) = 'on');

GRANT SELECT, INSERT, UPDATE, DELETE ON employees, attendance, payroll_adjustments, payslips TO :app_user;
