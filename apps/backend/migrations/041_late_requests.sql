-- 041: Ngày làm cố định trong tuần + đi trễ cần lý do, chủ shop duyệt.
-- Ca thường vào ngày nghỉ → tự tính là tăng ca. Vào ca trễ quá late_grace_minutes → nhân viên nhập lý do trên máy bán hàng,
-- chủ shop duyệt (tính đủ công như đúng giờ) hoặc không duyệt (tính từ giờ vào ca thực tế).

-- Thứ trong tuần theo getDay(): 0 = Chủ nhật, 1 = Thứ 2 … 6 = Thứ 7
ALTER TABLE payroll_settings
  ADD COLUMN work_days SMALLINT[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}' CHECK (work_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  ADD COLUMN late_grace_minutes INT NOT NULL DEFAULT 5 CHECK (late_grace_minutes BETWEEN 0 AND 120);

-- late_status: excused = trễ trong số phút cho phép (tự tính đúng giờ); pending / approved / rejected = chờ / đã / không duyệt
ALTER TABLE attendance
  ADD COLUMN late_minutes INT CHECK (late_minutes > 0),
  ADD COLUMN late_reason TEXT,
  ADD COLUMN late_status TEXT CHECK (late_status IN ('excused', 'pending', 'approved', 'rejected')),
  ADD COLUMN late_reviewed_at TIMESTAMPTZ,
  ADD CONSTRAINT attendance_late_ck CHECK ((late_minutes IS NULL) = (late_status IS NULL));
CREATE INDEX attendance_late_pending_idx ON attendance(tenant_id) WHERE late_status = 'pending';
