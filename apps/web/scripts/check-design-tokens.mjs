import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const allowed = new Set(['src/design-system/tokens.css']);
const colorRe = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|(?:rgb|hsl)a?\(/i;
const fontSizeRe = /font-size\s*:\s*[^;]*?\d+(?:\.\d+)?px|fontSize\s*:\s*['"`][^'"`]*?\d+(?:\.\d+)?px/i;
const upperRe = /text-transform\s*:\s*uppercase|textTransform\s*:\s*['"`]uppercase['"`]/i;
const shadowRe = /box-shadow\s*:\s*([^;]+)|boxShadow\s*:\s*(['"`])([\s\S]*?)\2/gi;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(css|jsx|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

function shadowOk(value) {
  const stripped = value.replace(/var\([^)]*\)/g, ' ').replace(/\bnone\b/g, ' ');
  return !/[^\s,]/.test(stripped);
}

const failures = [];

for (const path of walk(root)) {
  const rel = relative(root, path);
  if (allowed.has(rel)) continue;
  const lines = readFileSync(path, 'utf8').split('\n');
  lines.forEach((line, index) => {
    if (colorRe.test(line)) failures.push(`${rel}:${index + 1}: raw color`);
    if (fontSizeRe.test(line)) failures.push(`${rel}:${index + 1}: px font-size`);
    if (upperRe.test(line)) failures.push(`${rel}:${index + 1}: uppercase`);
  });
  const text = lines.join('\n');
  for (const match of text.matchAll(shadowRe)) {
    const value = match[1] ?? match[3] ?? '';
    if (!shadowOk(value)) {
      const line = text.slice(0, match.index).split('\n').length;
      failures.push(`${rel}:${line}: box-shadow is not a token`);
    }
  }
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log('design tokens ok');
