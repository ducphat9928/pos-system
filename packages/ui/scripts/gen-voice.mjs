/**
 * Tạo bộ đoạn âm giọng nữ cho loa báo tiền → packages/ui/src/voice/clips/<mã>.mp3 (danh sách mã: shared-types/voice-clips.ts).
 *   node packages/ui/scripts/gen-voice.mjs          (cần: pnpm --filter @pos/shared-types build, ffmpeg)
 * Nguồn giọng:
 *   AZURE_SPEECH_KEY + AZURE_SPEECH_REGION → Azure Speech (giọng vi-VN-HoaiMyNeural, dùng thương mại được — nên dùng cho bản phát hành)
 *   không có → edge-tts (python -m pip install edge-tts), cùng giọng HoaiMy — chỉ để phát triển / chạy thử
 * VOICE=vi-VN-NamMinhNeural để đổi sang giọng nam. Chạy lại là ghi đè toàn bộ.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICE_CLIP_TEXT } from '@pos/shared-types';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'src', 'voice', 'clips');
const voice = process.env.VOICE || 'vi-VN-HoaiMyNeural';
const azure = process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION;
const tmp = mkdtempSync(join(tmpdir(), 'pos-voice-'));
mkdirSync(outDir, { recursive: true });

const ffmpeg = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
// Bỏ khoảng lặng đầu/cuối (ghép liền mạch), mono 24 kHz 48 kbps — mỗi đoạn vài KB
const TRIM = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse';
const ENCODE = ['-ac', '1', '-ar', '24000', '-b:a', '48k'];

async function synth(text, file) {
  if (azure) {
    const ssml = `<speak version="1.0" xml:lang="vi-VN"><voice name="${voice}">${text}</voice></speak>`;
    const r = await fetch(`https://${process.env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': process.env.AZURE_SPEECH_KEY,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      },
      body: ssml,
    });
    if (!r.ok) throw new Error(`Azure ${r.status}: ${await r.text()}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  } else {
    execFileSync('python', ['-m', 'edge_tts', '--voice', voice, '--text', text, '--write-media', file]);
  }
}

const entries = Object.entries(VOICE_CLIP_TEXT);
let done = 0;
async function worker() {
  for (let e = entries.shift(); e; e = entries.shift()) {
    const [id, text] = e;
    const raw = join(tmp, `${id}.mp3`);
    for (let attempt = 1; ; attempt++) {
      try {
        await synth(text, raw);
        break;
      } catch (err) {
        if (attempt >= 3) throw err;
      }
    }
    ffmpeg(['-i', raw, '-af', TRIM, ...ENCODE, join(outDir, `${id}.mp3`)]);
    process.stdout.write(`\r${++done} đoạn`);
  }
}
await Promise.all(Array.from({ length: azure ? 4 : 6 }, worker));

// Tiếng "ting ting" trước câu đọc (giống chime() cũ: 1320 Hz rồi 1760 Hz)
ffmpeg([
  '-f', 'lavfi', '-i', 'sine=frequency=1320:duration=0.5',
  '-f', 'lavfi', '-i', 'sine=frequency=1760:duration=0.5',
  '-filter_complex', '[0]afade=t=out:st=0.01:d=0.49:curve=exp[a];[1]afade=t=out:st=0.01:d=0.49:curve=exp,adelay=180[b];[a][b]amix=inputs=2:normalize=0,volume=0.35',
  ...ENCODE, join(outDir, 'ting.mp3'),
]);
rmSync(tmp, { recursive: true, force: true });

// Danh sách import cho bộ phát (nhúng thành data URL: desktop nạp giao diện bằng file:// nên không fetch file được)
const ids = ['ting', ...Object.keys(VOICE_CLIP_TEXT)];
writeFileSync(
  join(root, 'src', 'voice', 'clips.ts'),
  [
    '// Tạo bởi scripts/gen-voice.mjs — không sửa tay.',
    '/// <reference path="./assets.d.ts" />',
    ...ids.map((id, i) => `import c${i} from './clips/${id}.mp3?inline';`),
    '',
    'export const CLIPS: Readonly<Record<string, string>> = {',
    ...ids.map((id, i) => `  ${id}: c${i},`),
    '};',
    '',
  ].join('\n'),
);
console.log(`\nXong: ${outDir} (${azure ? 'Azure' : 'edge-tts'} · ${voice})`);
