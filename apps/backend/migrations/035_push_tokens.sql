-- 035: Token thông báo đẩy Firebase của từng máy Android (POST /pos/push-token) — tiền vào thì máy chủ
-- đánh thức máy đọc loa báo tiền kể cả khi app chạy nền / tắt màn hình (src/bank/push.ts).
ALTER TABLE pos_installations ADD COLUMN push_token text, ADD COLUMN push_token_at timestamptz;
