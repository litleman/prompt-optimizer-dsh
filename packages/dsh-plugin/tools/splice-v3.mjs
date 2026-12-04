import { readFileSync, writeFileSync } from 'node:fs';

const file = 'D:/Apps/prompt-optimizer-dsh/packages/dsh-plugin/src/client.js';
let src = readFileSync(file, 'utf8');

const cssStart = '      const CSS = [';
const cssEnd = "      ].join('\\n');";
const cssNew = readFileSync('D:/Apps/prompt-optimizer-dsh/packages/dsh-plugin/src/_css_v3.js', 'utf8').trimEnd();
const startAt = src.indexOf(cssStart);
const endAt = src.indexOf(cssEnd);
if (startAt < 0 || endAt < 0 || endAt < startAt) throw new Error('CSS markers not found');
src = src.slice(0, startAt) + cssStart + '\n' + cssNew + '\n' + cssEnd + src.slice(endAt + cssEnd.length);

const pageStart = '      function SettingsPage() {';
const pageAt = src.indexOf(pageStart);
if (pageAt < 0) throw new Error('SettingsPage marker not found');
src = src.slice(0, pageAt) + readFileSync('D:/Apps/prompt-optimizer-dsh/packages/dsh-plugin/src/_page_v3.js', 'utf8').trimEnd() + '\n';

writeFileSync(file, src, 'utf8');
console.log('spliced', file, src.split('\n').length, 'lines');
