import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, '..');

const cssPath = join(root, 'ui', 'src', 'styles.css');
const entryPath = join(root, 'ui', 'src', 'app.js');
const outDir = join(root, 'dist');
const outPath = join(outDir, 'app.html');

const css = readFileSync(cssPath, 'utf8');
const bundled = await esbuild.build({
  entryPoints: [entryPath],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  write: false
});

const js = bundled.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Antigravity Quiz Studio</title>
  <style>
${css}
  </style>
</head>
<body>
  <div id="app"></div>
  <script type="module">
${js}
  </script>
</body>
</html>
`;

const bytes = Buffer.byteLength(html, 'utf8');
if (bytes >= 10 * 1024 * 1024) {
  throw new Error(`Built HTML exceeds 10 MiB limit (${bytes} bytes)`);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(outPath, html, 'utf8');
console.log(`Built ${outPath} (${(bytes / 1024).toFixed(1)} KiB)`);
