import { readFileSync, writeFileSync } from 'node:fs';
const p = 'src/_css_v6.js';
const text = readFileSync(p, 'utf8');
let n = 0;
const out = text.split('\n').map((line) => {
  const m = line.match(/^(\s*)'\.pod-(?!root)/);
  if (!m) return line;
  n += 1;
  return line.replace(/^(\s*)'\.pod-/, "$1'.pod-root .pod-");
}).join('\n');
writeFileSync(p, out, 'utf8');
console.log('prefixed', n, 'selectors');
