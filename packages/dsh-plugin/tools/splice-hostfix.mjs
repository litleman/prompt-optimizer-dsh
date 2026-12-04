import { readFileSync, writeFileSync } from 'node:fs';
const block = readFileSync('src/_css_host_fix.js', 'utf8').replace(/\r\n/g, '\n').trimEnd();
for (const file of ['src/client.js', 'src/_css_v3.js']) {
  let text = readFileSync(file, 'utf8');
  const startMark = '/* 宿主全局样式会用';
  const endMark = "      ].join('\\n');";
  const s = text.indexOf(startMark);
  const e = text.indexOf(endMark, s);
  if (s < 0 || e < 0) { console.log(file, 'markers missing', s, e); continue; }
  text = text.slice(0, s) + block + '\n' + text.slice(e);
  writeFileSync(file, text, 'utf8');
  console.log(file, 'replaced, size', text.length);
}
