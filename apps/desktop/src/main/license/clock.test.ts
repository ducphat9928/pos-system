import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { effectiveTime, offlineStatus, ROLLBACK_TOLERANCE_MS } from './clock';

const H = 60 * 60_000;
const D = 24 * H;

describe('Giờ tính hạn license (chống chỉnh lùi giờ máy)', () => {
  test('giờ bình thường: dùng giờ máy, ghi nhận mốc mới', () => {
    const r = effectiveTime(1000 * D, 999 * D, 998 * D);
    assert.deepEqual(r, { now: 1000 * D, rollback: false, nextMaxSeen: 1000 * D });
  });

  test('lùi giờ sau khi app đã thấy giờ thật → tính theo mốc đã thấy, báo chỉnh giờ', () => {
    const r = effectiveTime(990 * D, 1000 * D, 0);
    assert.equal(r.now, 1000 * D);
    assert.equal(r.rollback, true);
    assert.equal(r.nextMaxSeen, 1000 * D);
  });

  test('lùi giờ TRƯỚC khi app kịp thấy giờ thật (hoặc xoá mốc trong DB) → không qua được giờ máy chủ ký license', () => {
    // Máy chủ ký license ngày 1000; máy bị chỉnh về ngày 900 ngay từ đầu, chưa từng lưu mốc nào
    const r = effectiveTime(900 * D, 0, 1000 * D);
    assert.equal(r.now, 1000 * D);
    assert.equal(r.rollback, true);
  });

  test('đồng hồ máy chậm hơn máy chủ vài phút: không coi là chỉnh giờ', () => {
    const r = effectiveTime(1000 * D - 5 * 60_000, 0, 1000 * D);
    assert.equal(r.rollback, false);
    assert.equal(r.now, 1000 * D);
    assert.ok(5 * 60_000 < ROLLBACK_TOLERANCE_MS);
  });
});

describe('Bắt buộc lên mạng xác thực định kỳ (chế độ mạng của shop)', () => {
  const iat = 1000 * D;
  test('license cũ không có giới hạn → không khoá', () => {
    assert.equal(offlineStatus(iat, undefined, 2000 * D), null);
  });
  test('chế độ thường 7 ngày: ngày thứ 6 còn 1 ngày, ngày thứ 7 khoá', () => {
    assert.deepEqual(offlineStatus(iat, 7, iat + 6 * D), { maxDays: 7, daysLeft: 1, exceeded: false });
    assert.equal(offlineStatus(iat, 7, iat + 7 * D)!.exceeded, true);
  });
  test('chế độ chợ 30 ngày: 20 ngày offline vẫn bán', () => {
    const s = offlineStatus(iat, 30, iat + 20 * D)!;
    assert.equal(s.exceeded, false);
    assert.equal(s.daysLeft, 10);
  });
  test('lùi giờ máy không kéo dài được: giờ tính hạn không nhỏ hơn iat', () => {
    const { now } = effectiveTime(iat - 30 * D, 0, iat);
    assert.equal(offlineStatus(iat, 7, now)!.daysLeft, 7);
  });
});
