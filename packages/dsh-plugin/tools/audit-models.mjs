// 审查用探针：在多个临时 profile 里放不同形态的 cordis.patch.yml，跑真实 /models handler。
// 跑法：node tools/audit-models.mjs
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const cases = [
  ['标准 llm-pi-ai 结构', `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
            name: Alpha One
      beta:
        models:
          - id: m-2
- id: other
`],
  ['inline 数组形态', `- id: llm-pi-ai
  config:
    providers:
      alpha:
        models: [{ id: m-1 }]
`],
  ['flow 映射 + 引号', `- id: llm-pi-ai
  config:
    providers:
      "alpha":
        models:
          - "id": m-1
`],
  ['tab 缩进', '- id: llm-pi-ai\n  config:\n    providers:\n\talpha:\n\t  models:\n\t    - id: m-1\n'],
  ['锚点复用', `- id: llm-pi-ai
  config:
    providers:
      alpha: &base
        models:
          - id: m-1
      beta:
        <<: *base
`],
  ['providers 在别的插件下', `- id: llm-other
  config:
    providers:
      gamma:
        models:
          - id: m-9
- id: llm-pi-ai
  config:
    providers:
      alpha:
        models:
          - id: m-1
`],
];

async function run(label, yml) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'po-audit-'));
  if (yml !== null) await writeFile(path.join(dir, 'cordis.patch.yml'), yml, 'utf8');
  process.env.DSH_PROFILE_DIR = dir;
  const mod = await import('../dist/index.js?case=' + encodeURIComponent(label));
  const routes = [];
  mod.apply({ get: () => null, effect: (fn) => fn(), webServer: { register: (r) => { routes.push(r); return () => {}; } }, llm: { stream: async function* () {} } });
  const handler = routes[0].handler;
  const chunks = [];
  await handler({ url: '/api/prompt-optimizer-dsh/models', method: 'GET', [Symbol.asyncIterator]: async function* () {} }, {
    statusCode: 0, setHeader() {}, end(b) { if (b) chunks.push(Buffer.from(b)); },
  });
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  console.log(label + ' -> ' + JSON.stringify(data.options.map((o) => o.provider + '/' + o.model)) + ' selected=' + JSON.stringify(data.selected) + ' session=' + JSON.stringify(data.session));
}

for (const [label, yml] of cases) await run(label, yml);
await run('yml 不存在', null);
