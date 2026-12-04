# view-prompt-optimizer（DSH 插件）

在 DSH 里优化提示词：会话输入框选中文字右键「提示词优化」即改写到原位，左侧栏另有模板库页面。

## 目录

- `src/host.js` 宿主：注册 `/api/prompt-optimizer-dsh` 路由，读模板、存覆盖、调模型。
- `src/client.js` 客户端：左栏图标 + 模板页 + 右键菜单 + 顶部提示条（含撤销）。
- `src/_css_v*.js`、`src/_page_v3.js` 页面样式与界面的源片段，由 `tools/splice-*.mjs` 拼进 `client.js`。
- `test/` 路由（48 项）、页面（32 项）、可移植性（50 项）自测；`tools/visual/` 离线渲染台与回归探针。
- `PORTABILITY.md` 换宿主 / 换机器 / 换 profile 时的行为清单与已知限制。

## 构建

```powershell
node build.mjs
```

输出 `dist/index.js`（宿主）与 `dist/client.js`（客户端），构建末尾会做一次静态校验。

## 部署

把 `dist`、`package.json`、`cordis.patch.yml`、`README.md` 复制到
`D:\DeepSeekHarness\database\profiles\desktop\created-plugins\prompt-optimizer\`，
在 `profiles\desktop\package.json` 里加 `"@dsh-local/view-prompt-optimizer": "link:.../created-plugins/prompt-optimizer"`，
插件自身的 `cordis.patch.yml` 里保留：

```yaml
- insert:
    - id: "@dsh-local/view-prompt-optimizer:prompt-optimizer"
      name: "@dsh-local/view-prompt-optimizer"
```

宿主侧改动需要重启 DSH；客户端 bundle 在页面上 `Ctrl+Shift+R` 后生效。

## 模型通道

默认走 `opencode-go-nothink`（同上游、只声明 `off`/`low` 两档，`off` 映射成 thinking disabled），
改写不需要思考，实测首 token 从 ~3.7s 降到 ~1.5s。该路由要在
`profiles\desktop\cordis.patch.yml` 的 `llm-pi-ai.providers` 里声明：

```yaml
opencode-go-nothink:
  displayName: OpenCode (no thinking)
  baseURL: https://opencode.ai/inference/go/v1
  apiKeyEnv: OPENCODE_GO_API_KEY
  api: openai-completions
  models:
    - id: deepseek-v4.1-flash
      reasoningEfforts:
        off:
        low: low
      compat:
        thinkingFormat: deepseek
```

profile 没有这条路由时，插件会自动退回会话模型，不报死。也可以显式固定模型：在
`prompt-optimizer-dsh.json` 里写 `model: { provider: "...", model: "...", reasoningEffort: "..." }`。

### 页头的「优化模型」下拉框

页面状态行有一个下拉框，默认 **未选择**（此时按上面的规则回落：会话模型 → `opencode-go-nothink`）。
选中后立刻写进 `prompt-optimizer-dsh.json` 的 `optimizeModel: { provider, model }`，重开页面会回填最近一次选择。

- 选项来源：用 `js-yaml` 真解析 `cordis.patch.yml`，**只取 `id: llm-pi-ai` 那个插件条目**的 `config.providers`。
  块状 / flow / 引号键 / 锚点 / `- insert:` 嵌套 / BOM+CRLF / 字符串模型都能解析（见 `test/portability.mjs`）。
- 解析失败或文件缺失时**不再静默空列表**：`GET /models` 带 `error` 字段，页面上直接显示原因。
- 缓存里的模型从配置里消失时**不会自动换默认**，下拉框回到「未选择」并提示「上次选择的 X 已不可用，请重新选择」。
- 选中的模型调用失败过一次时，`/models` 的 `invalid` 会带上它，页面提示「调用失败过，换一个或重试」（仅本进程内记忆）。
- 想恢复「跟随会话模型」：把下拉框切回「未选择」即可（写 `optimizeModel: null`）。

> 历史教训：早期版本有个 `/inspect` 调试路由，把 async 的 `llm.listModels()` 塞进同步 `try/catch`，
> rejected promise 变成 unhandled rejection，被 `dsh-app-boot` 当 fatal 直接 `exit(1)` 干掉整个宿主。
> 该路由与 `/probe-effort` 已删除；插件里调用任何 async 服务方法都必须在 `try/catch` 里 `await`。

## 替换与撤销

会话输入框是框架托管的 `contenteditable`，直接改 DOM 会被框架重渲染覆盖（表现为只删不插、撤销失效）。
写回统一走 `document.execCommand('insertText')`，撤销优先 `document.execCommand('undo')`，
两者都失败才退回 DOM 兜底。回归探针：`node tools/visual/replace-probe.mjs`。
