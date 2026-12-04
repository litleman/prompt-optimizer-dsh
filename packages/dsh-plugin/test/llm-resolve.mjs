// 验证模型服务的取法：
// ① 没有 ctx.llm、只有 ctx.get('languageModel') 时能退回并 200；
// ② 任何名字都取不到时 /optimize 回 503（插件本身仍加载，不 pending）。
// 两个场景要各自 fresh 一次模块（services 是模块级缓存），所以带 query 重新 import。
import assert from 'node:assert';

const base = new URL('../dist/index.js', import.meta.url).href;

function makeCtx(llm) {
  const routes = [];
  const ctx = {
    get: (name) => {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'p', model: 'm' }) };
      if (name === 'languageModel' || name === 'llm' || name === 'model') return llm;
      return null;
    },
    effect: (fn) => fn(),
    webServer: { register: (r) => { routes.push(r); return () => {}; } },
  };
  return { ctx, routes };
}

async function call(handler, method, sub, body) {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
  const req = {
    url: '/api/prompt-optimizer-dsh' + sub,
    method,
    async *[Symbol.asyncIterator]() {
      if (payload) yield payload;
    },
  };
  const chunks = [];
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { if (b !== undefined && b !== null) chunks.push(Buffer.isBuffer(b) ? b : Buffer.from(String(b), 'utf8')); },
  };
  await handler(req, res);
  let data = null;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* 非 JSON */ }
  return { status: res.statusCode, data };
}

process.env.DSH_PROFILE_DIR = process.env.DSH_PROFILE_DIR || process.env.TEMP;

// --- 场景一：只有 get('languageModel') ---
{
  const mod = await import(base + '?case=fallback');
  const { ctx, routes } = makeCtx({
    async *stream() {
      yield { type: 'text-delta', text: '  把这段需求拆成三步再动手  ' };
    },
  });
  mod.apply(ctx);
  const r = await call(routes[0].handler, 'POST', '/optimize', { text: '帮我写个登录页' });
  assert.strictEqual(r.status, 200, '退回 languageModel 后应 200，实际 ' + r.status + ' ' + JSON.stringify(r.data));
  assert.strictEqual(r.data.text, '把这段需求拆成三步再动手');
}

// --- 场景二：一个都取不到 ---
{
  const mod = await import(base + '?case=none');
  const { ctx, routes } = makeCtx(null);
  mod.apply(ctx);
  const r = await call(routes[0].handler, 'POST', '/optimize', { text: '随便一句话' });
  assert.strictEqual(r.status, 503, '无模型服务应 503，实际 ' + r.status);
  assert.ok(String(r.data.error).includes('llm'), '503 文案应点明 llm 服务：' + r.data.error);
}

console.log('passed llm-resolve (fallback 200 / 无服务 503)');
