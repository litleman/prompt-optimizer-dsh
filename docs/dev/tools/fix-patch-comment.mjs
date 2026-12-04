// 把 profile patch 里那条被 pwsh 写成 mojibake 的注释替换成 ASCII 注释，其余内容一字不动。
import fs from 'node:fs';

const file = process.argv[2];
const text = fs.readFileSync(file, 'utf8');
const lines = text.split(/\r?\n/);
let changed = 0;
const out = lines.map((line) => {
  if (line.startsWith('# >>> prompt-optimizer-dsh') && !/^[\x20-\x7e]*$/.test(line)) {
    changed += 1;
    return '# >>> prompt-optimizer-dsh (prompt optimizer: composer right-click + sidebar page)';
  }
  return line;
});
if (!changed) {
  console.log('nothing to fix');
} else {
  fs.writeFileSync(file, out.join('\n'), 'utf8');
  console.log('fixed ' + changed + ' line(s)');
}
