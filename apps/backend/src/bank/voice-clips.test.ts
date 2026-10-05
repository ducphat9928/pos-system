import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bankVoiceClips, numberClips, readVietnameseNumber, VOICE_CLIP_TEXT, voiceClipsText } from '@pos/shared-types';

test('đoạn âm ghép lại đọc đúng như readVietnameseNumber', () => {
  const edge = [0, 1, 5, 10, 11, 14, 15, 21, 24, 25, 100, 101, 105, 110, 115, 1000, 1005, 10_000, 100_000, 1_000_000, 1_005_000, 1_250_000,
    1_000_000_000, 1_000_000_005, 2_100_000_000, 999_999_999_999];
  const rnd = Array.from({ length: 200_000 }, (_, i) => Math.floor(Math.random() * 10 ** (1 + (i % 12))));
  for (const n of [...edge, ...rnd]) {
    const clips = numberClips(n);
    for (const c of clips) assert.ok(VOICE_CLIP_TEXT[c], `thiếu đoạn âm ${c}`);
    assert.equal(voiceClipsText(clips), readVietnameseNumber(n), String(n));
  }
});

test('câu báo tiền', () => {
  assert.equal(voiceClipsText(bankVoiceClips(150_000)), 'Đã nhận một trăm năm mươi nghìn đồng');
  assert.deepEqual(bankVoiceClips(150_000), ['da_nhan', 'h1', 'n50', 'nghin', 'dong']);
  assert.equal(voiceClipsText(bankVoiceClips(20_000, 50_000)), 'Đã nhận hai mươi nghìn đồng. Đơn còn thiếu năm mươi nghìn đồng');
});
