import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { describe, test } from 'node:test';
import { gzipText, nextSyncDelay, SYNC_INTERVAL_MS, SYNC_MAX_BACKOFF_MS } from './sync-schedule';

describe('Nhịp đồng bộ (chống dồn máy chủ)', () => {
  test('bình thường ~30 giây, lệch ngẫu nhiên ±20%', () => {
    assert.equal(nextSyncDelay(0, 0.5), SYNC_INTERVAL_MS);
    assert.equal(nextSyncDelay(0, 0), SYNC_INTERVAL_MS * 0.8);
    assert.equal(nextSyncDelay(0, 1), SYNC_INTERVAL_MS * 1.2);
  });

  test('lỗi liên tiếp → lùi dần, tối đa 10 phút', () => {
    assert.equal(nextSyncDelay(1, 0.5), 60_000);
    assert.equal(nextSyncDelay(2, 0.5), 120_000);
    assert.equal(nextSyncDelay(3, 0.5), 240_000);
    assert.equal(nextSyncDelay(10, 0.5), SYNC_MAX_BACKOFF_MS);
  });

  test('nén gzip: giải nén ra đúng nội dung, nhỏ hơn nhiều', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: `row-${i}`, name: 'Cà phê sữa đá', total: 25000, updated_at: '2026-10-04T10:00:00.000Z' }));
    const text = JSON.stringify({ entity: 'orders', rows });
    const gz = await gzipText(text);
    assert.equal(gunzipSync(gz).toString('utf8'), text);
    assert.ok(gz.length < text.length * 0.3, `${gz.length} / ${text.length}`);
  });
});
