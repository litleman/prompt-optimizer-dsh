// 把 src/_page.js 的整段 SettingsPage 拼进 src/client.js，替代旧的扁平列表页。
// 只用 marker 定位，避免用 pwsh 读改写中文源码（上次就是这么把编码搞坏的）。
import { readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const clientPath = path.join(dir, '..', 'src', 'client.js');
const pagePath = path.join(dir, '..', 'src', '_page.js');

const client = await readFile(clientPath, 'utf8');
const page = await readFile(pagePath, 'utf8');

const start = client.indexOf('      function SettingsPage() {');
const end = client.indexOf('\n      return {\n        name: PLUGIN_ID,');
if (start < 0) throw new Error('找不到 SettingsPage 起点');
if (end < 0) throw new Error('找不到 SettingsPage 终点');

const next = client.slice(0, start) + page.trimEnd() + '\n' + client.slice(end);
await writeFile(clientPath, next, 'utf8');
await unlink(pagePath);
console.log('spliced bytes', client.length, '->', next.length);
