-- 007: Số máy POS trong shop (01–99) — ghép vào mã đơn HD + yyMMdd + số máy + STT để nhiều máy cùng shop không trùng mã.
-- Không tái sử dụng số của máy đã thu hồi (đơn cũ của máy đó vẫn mang số này).

ALTER TABLE pos_installations ADD COLUMN terminal_no INT CHECK (terminal_no BETWEEN 1 AND 99);

UPDATE pos_installations p SET terminal_no = x.n
FROM (SELECT id, row_number() OVER (PARTITION BY tenant_id ORDER BY activated_at, id) AS n FROM pos_installations) x
WHERE x.id = p.id;

ALTER TABLE pos_installations ALTER COLUMN terminal_no SET NOT NULL;
ALTER TABLE pos_installations ADD CONSTRAINT pos_installations_terminal_uniq UNIQUE (tenant_id, terminal_no);
