import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const reqs = [];
p.on('request', (r) => { if (r.url().includes('prompt-optimizer')) reqs.push(r.url()); });
await p.goto('http://127.0.0.1:50993', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(4000);
const found = await p.evaluate(() => {
  const hits = [];
  document.querySelectorAll('*').forEach((el) => {
    const t = (el.textContent || '').trim();
    if (t === '提示词优化' && el.children.length === 0) hits.push(el.tagName + '.' + el.className);
  });
  return { hits, swatches: document.querySelectorAll('.pod-swatch').length };
});
console.log(JSON.stringify(found));
if (found.hits.length) {
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('*')].find((e) => (e.textContent || '').trim() === '提示词优化' && e.children.length === 0);
    (el.closest('[role="button"],button,div') || el).click();
  });
  await p.waitForTimeout(2500);
  const after = await p.evaluate(() => ({ swatches: document.querySelectorAll('.pod-swatch').length, cards: document.querySelectorAll('.pod-card').length }));
  console.log('after click:', JSON.stringify(after));
  await p.screenshot({ path: 'out\\live-check.png' });
}
console.log('reqs:', reqs.slice(0, 5).join(' | '));
await b.close();
