import { readFileSync } from 'node:fs';
const buf = readFileSync('D:/DeepSeekHarness/DSH NEXT/resources/app.asar');
const text = buf.toString('latin1');
const re = /[^{}]{0,90}button[^{}]{0,60}\{[^{}]{0,240}\}/g;
const hits = [];
let m;
while ((m = re.exec(text)) && hits.length < 400) {
  const body = m[0];
  if (/text-align|justify-content|align-items/.test(body)) hits.push(body.replace(/[\x00-\x1f]+/g, ' ').trim());
}
const uniq = [...new Set(hits)];
console.log(uniq.length);
console.log(uniq.slice(0, 12).join('\n---\n'));
