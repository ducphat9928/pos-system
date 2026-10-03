-- 004: Kỳ nghỉ (Tết, lễ dài) — mốc khoá rơi vào kỳ nghỉ thì lùi sang sau kỳ nghỉ (ADMIN_PLAN mục 5.1).

CREATE TABLE holiday_windows (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  starts_on  DATE NOT NULL,
  ends_on    DATE NOT NULL,           -- tính cả ngày này
  created_by UUID REFERENCES admin_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  CHECK (ends_on - starts_on <= 31)   -- chặn gõ nhầm năm
);
CREATE INDEX holiday_windows_range_idx ON holiday_windows(starts_on, ends_on);

GRANT SELECT, INSERT, DELETE ON holiday_windows TO :app_user;
