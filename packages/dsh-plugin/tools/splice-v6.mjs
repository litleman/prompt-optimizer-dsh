import { readFileSync, writeFileSync } from 'node:fs';
const block = readFileSync('src/_css_v6.js', 'utf8').replace(/\r\n/g, '\n').trimEnd();
const file = 'src/client.js';
let text = readFileSync(file, 'utf8');
const endMark = "      ].join('\\n');";
const startMark = '/* ===== v6 版式收敛';
const at = text.indexOf(endMark);
if (at < 0) throw new Error('join marker missing');
const existing = text.indexOf(startMark);
if (existing >= 0) {
  text = text.slice(0, existing) + block + '\n' + text.slice(at);
} else {
  text = text.slice(0, at) + block + '\n' + text.slice(at);
}
writeFileSync(file, text, 'utf8');
console.log('spliced v6, size', text.length);
