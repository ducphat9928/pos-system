-- 036: Kết nối ngân hàng (tự xác nhận đơn + loa đọc tiền) thành dịch vụ thêm, phí bên trung gian do shop trả —
-- bỏ khỏi mô tả gói F&B Chuyên nghiệp. Chỉ sửa khi Admin chưa đổi mô tả. Cờ bankWebhook / tts giữ nguyên (Admin tự bật / tắt).
UPDATE plans SET description = 'Đa quầy, nhiều thu ngân, chấm công & tính lương nhân viên'
WHERE code = 'fnb_pro' AND description = 'Đa quầy, tiền về tự xác nhận, loa đọc tiền, chấm công & tính lương nhân viên';
