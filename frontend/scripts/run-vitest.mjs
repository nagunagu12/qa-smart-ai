// Starts Vitest from a canonical working directory.
// On Windows, a lowercase drive letter (c:\ instead of C:\) makes Vite load the same
// module under two different paths, and every test file then fails with
// "Cannot read properties of undefined (reading 'config')".
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cwd = process.platform === 'win32'
  ? process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase())
  : process.cwd();
const vitest = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs');

const result = spawnSync(process.execPath, [vitest, ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
