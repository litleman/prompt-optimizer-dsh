import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://127.0.0.1:50993', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(5000);
await p.screenshot({ path: 'out\\live-home.png' });
const texts = await p.evaluate(() => [...document.querySelectorAll('[title],[aria-label]')].map((e) => (e.getAttribute('title') || e.getAttribute('aria-label') || '').trim()).filter(Boolean).slice(0, 40));
console.log(JSON.stringify(texts));
await b.close();
