// Chạy test main process bằng Node của Electron (có node:sqlite giống lúc app chạy thật).
// Dùng: pnpm --filter @pos/desktop test
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electron = createRequire(import.meta.url)('electron'); // đường dẫn file chạy Electron
const files = readdirSync(join(root, 'src/main'), { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => join('src/main', f));

const r = spawnSync(electron, ['--import', 'tsx', '--test', ...files], {
  cwd: root,
  stdio: 'inherit',
  // tsconfig.node.json có alias @shared/* như lúc build main
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TSX_TSCONFIG_PATH: join(root, 'tsconfig.node.json') },
});
process.exit(r.status ?? 1);
