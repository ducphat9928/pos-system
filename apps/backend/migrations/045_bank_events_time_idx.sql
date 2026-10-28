-- 045: Thống kê lượt tiền vào theo ngày / tuần / tháng (modules/bank-usage.ts) và đếm lượt tính phí (bank/billing.ts)
-- lọc pos_bank_events theo thời gian nhận.
CREATE INDEX pos_bank_events_tenant_time_idx ON pos_bank_events(tenant_id, created_at);
CREATE INDEX pos_bank_events_time_idx ON pos_bank_events(created_at);
