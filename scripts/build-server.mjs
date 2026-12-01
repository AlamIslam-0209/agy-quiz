import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, '..');
const outDir = join(root, 'dist');
const outFile = join(outDir, 'server.mjs');

mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [join(root, 'server', 'index.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node20'],
  outfile: outFile,
  minify: false,
  banner: {
    js: [
      "import { createRequire as __agyCreateRequire } from 'node:module';",
      "const require = __agyCreateRequire(import.meta.url);"
    ].join('\n')
  }
});

console.log(`Built portable MCP server bundle at ${outFile}`);
