import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '..');
const targetDir = join(homedir(), '.gemini', 'config', 'plugins', 'agy-quiz');

const serverBundle = join(repoRoot, 'dist', 'server.mjs');
const uiBundle = join(repoRoot, 'dist', 'app.html');
if (!existsSync(serverBundle) || !existsSync(uiBundle)) {
  throw new Error('Build artifacts missing in dist/. Run "npm run build" before installing.');
}

mkdirSync(join(targetDir, 'assets'), { recursive: true });
mkdirSync(join(targetDir, 'skills', 'agy-quiz'), { recursive: true });
mkdirSync(join(targetDir, 'rules'), { recursive: true });
mkdirSync(join(targetDir, 'dist'), { recursive: true });

copyFileSync(join(repoRoot, 'plugin.json'), join(targetDir, 'plugin.json'));
copyFileSync(join(repoRoot, 'mcp_config.json'), join(targetDir, 'mcp_config.json'));
copyFileSync(join(repoRoot, 'assets', 'logo.svg'), join(targetDir, 'assets', 'logo.svg'));
copyFileSync(join(repoRoot, 'skills', 'agy-quiz', 'SKILL.md'), join(targetDir, 'skills', 'agy-quiz', 'SKILL.md'));
copyFileSync(join(repoRoot, 'rules', 'AGENTS.md'), join(targetDir, 'rules', 'AGENTS.md'));
copyFileSync(serverBundle, join(targetDir, 'dist', 'server.mjs'));
copyFileSync(uiBundle, join(targetDir, 'dist', 'app.html'));

console.log(`Installed self-contained agy-quiz plugin bundle to ${targetDir}`);
