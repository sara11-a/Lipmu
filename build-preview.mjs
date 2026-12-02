import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const source = join(root, 'public');
const output = join(root, 'dist');
const html = readFileSync(join(source, 'index.html'), 'utf8');
const preview = html.replace(
  '<script src="/app.js" defer></script>',
  '<script src="./browser-preview.js" defer></script>\n  <script src="./app.js" defer></script>',
).replace('href="/style.css"', 'href="./style.css"');

mkdirSync(output, { recursive: true });
for (const name of ['style.css', 'app.js', 'browser-preview.js']) {
  copyFileSync(join(source, name), join(output, name));
}
writeFileSync(join(output, 'index.html'), preview);

if (process.argv[2]) {
  const css = readFileSync(join(source, 'style.css'), 'utf8');
  const scripts = ['browser-preview.js', 'app.js'].map((name) => readFileSync(join(source, name), 'utf8'));
  const standalone = html.replace('<link rel="stylesheet" href="/style.css">', () => '<style>\n' + css + '\n</style>')
    .replace('<script src="/app.js" defer></script>', '')
    .replace('</body>', () => scripts.map((code) => '<script>\n' + code + '\n</script>').join('\n') + '\n</body>');
  writeFileSync(process.argv[2], standalone);
}
