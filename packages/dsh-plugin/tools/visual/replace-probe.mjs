/**
 * 回归探针：contenteditable 里选中文本 → 右键「提示词优化」→ 写回 → 撤销。
 * 模型调用被 page.route 拦截，注入固定结果，所以不需要真的联网。
 *
 * 断言（全部为真才算通过）：
 *   1) 替换后输入框包含新文本、不再包含被替换的原文；
 *   2) 撤销后回到原文；
 *   3) 全程没有 pageerror。
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const REPLACEMENT = '把「做个用户调研」改写成含目标、对象、方法、产出的一句话任务。';
const ORIGINAL = '做个用户调研';

const files = {
  '/harness.html': [join(here, 'harness.html'), 'text/html; charset=utf-8'],
  '/dist/client.js': [join(root, 'dist', 'client.js'), 'text/javascript; charset=utf-8'],
};

const server = createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  const hit = files[path];
  if (!hit) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': hit[1] });
  res.end(readFileSync(hit[0]));
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err && err.message)));

await page.route('**/api/prompt-optimizer-dsh/**', async (route) => {
  const url = route.request().url();
  if (url.includes('/optimize')) {
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ ok: true, text: REPLACEMENT, model: 'stub-model' }),
    });
    return;
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, templates: [] }) });
});

await page.goto(origin + '/harness.html', { waitUntil: 'load', timeout: 20000 });
await page.waitForFunction('window.__READY === true', null, { timeout: 10000 });

// 造一个受控的 contenteditable：模拟 DSH 输入框（框架托管、有选区）。
await page.evaluate((original) => {
  const box = document.createElement('div');
  box.id = 'probe-box';
  box.setAttribute('contenteditable', 'true');
  box.style.cssText = 'position:fixed;left:40px;bottom:120px;width:420px;height:60px;border:1px solid #ccc;padding:8px;background:#fff;color:#111';
  box.textContent = original;
  document.body.appendChild(box);
  box.focus();
  const range = document.createRange();
  range.selectNodeContents(box);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: window.innerHeight - 100 });
  box.dispatchEvent(event);
}, ORIGINAL);

await page.waitForSelector('.pm-menu', { timeout: 5000 });
await page.click('.pm-menu .pm-item');
await page.waitForSelector('.pm-toast', { timeout: 10000 });
await page.waitForTimeout(600);

const afterReplace = await page.evaluate(() => ({
  text: document.getElementById('probe-box').textContent,
  toast: document.querySelector('.pm-toast') ? document.querySelector('.pm-toast').textContent : '',
}));

let afterUndo = null;
if (afterReplace.toast.includes('撤销')) {
  const buttons = await page.$$('.pm-toast .pm-toast-btn');
  if (buttons[0]) await buttons[0].click();
  await page.waitForTimeout(300);
  afterUndo = await page.evaluate(() => document.getElementById('probe-box').textContent);
}

await browser.close();
server.close();

const replacedOk = afterReplace.text.trim() === REPLACEMENT.trim();
const undoOk = typeof afterUndo === 'string' && afterUndo.trim() === ORIGINAL.trim();
console.log(JSON.stringify({ afterReplace, afterUndo, replacedOk, undoOk, errors }, null, 2));
process.exit(replacedOk && undoOk && errors.length === 0 ? 0 : 1);
