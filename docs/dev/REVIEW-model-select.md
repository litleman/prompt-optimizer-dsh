# 「优化模型」下拉框：可移植性与宿主状态适配审查

审查对象：`packages/dsh-plugin` 的 `/models` 路由、`/config` 的 `optimizeModel` 分支、
`currentModel()` 选择链，以及客户端 `#pod-model-select`。
证据来源：源码与实测探针（`tools/audit-models.mjs`，对 7 组 YAML 夹具跑真实 handler）。

## 一、可移植性：不通过（当前实现）

结论：**该功能只在「profile 的 `cordis.patch.yml` 里由 llm-pi-ai 以标准块状 YAML 声明 providers」这一种形态下成立**，
其余宿主形态下要么静默空列表，要么列出错误来源。

实测（`node tools/audit-models.mjs`）：

| 夹具 | 结果 |
|---|---|
| 标准 `providers:` → `models:` → `- id:` | `alpha/m-1, beta/m-2` ✅ |
| `models: [{ id: m-1 }]`（inline 数组） | `[]` ❌ |
| `"alpha":` + `- "id": m-1`（flow/引号键） | `[]` ❌ |
| tab 缩进 | `[]` ❌ |
| `alpha: &base` 锚点复用 | `[]` ❌ |
| providers 写在别的插件块下 | `gamma/m-9`（串源）❌ |
| `cordis.patch.yml` 不存在 | `[]`（无可区分提示） |

### 应覆盖的测试矩阵（判定范围）

- 宿主类型：desktop（Electron/asar）、web profile、headless/CLI；以及「插件装在 desktop、页面在 web」的错配。
- 宿主版本：满足 `webServer.register` + `slots` 契约的版本（本机 2.0.24-next 实测可用）；更老版本缺 `webServer` 时应静默不注册，而不是抛错。
- 运行环境：Windows / Linux / macOS（换行 CRLF+LF、路径分隔符、profile 只读、多实例并发）。
- 宿主状态：`llm` 服务未就绪、provider 未注册或 `apiKeyEnv` 缺失、`agentDefaultModel` 不可用、yml 缺失/含 BOM/被别的插件覆盖、用户在会话里切换过模型。

### 判定标准

1. 每个组合下 `GET /models` 返回 200，且 `options` 与**运行时真正可调用**的模型集合一致（不一致必须给出原因字段）。
2. 选中后 `POST /optimize` 的响应 `provider/model` 必须等于所选，且假 `llm.stream` 收到的请求与之相同。
3. 模型被移除时：`selected=null` 且 `stale` 指向被移除项，UI 有可见提示。
4. 全流程 `unhandledRejection` 计数为 0（上次崩溃的回归闸）。
5. 解析失败不得静默：必须有「未能解析模型清单」的可见状态。

### 测试方法

- 用夹具目录 + `DSH_PROFILE_DIR` 起真实 handler（本次探针即此法），逐夹具断言 1–5。
- 假 `llm.stream` 记录请求体，断言 `provider/model/reasoningEffort`。
- 只读 profile 用 ACL 只读目录模拟；并发用两个进程同时 `POST /config`。

## 二、是否按宿主状态动态调用：部分满足

调用链：`POST /optimize` → `optimize()`（`src/host.js:354`）→ `thinking` 判定（`:373`）→
`currentModel()`（`:317`）→ 校验 `availableModels()`（`:323`）→ `runStream()`（`:414`）→ `llm.stream({provider, model, messages, sessionId})`。

配置来源与优先级（`currentModel`）：

1. `config.model`（遗留固定项，`source:'config'`）
2. 用户选择 `config.optimizeModel`，且仍在本 profile 的 models 清单里（`source:'selected'`）
3. `agentDefaultModel.currentSelection()`（`source:'agent-default'`）
4. 常量 `FAST_MODEL = opencode-go-nothink/deepseek-v4.1-flash/off`（`source:'fast'`）

宿主状态维度覆盖情况：

| 维度 | 是否纳入 | 说明 |
|---|---|---|
| 宿主类型/版本 | 否 | 无版本探测，仅靠接口存在性 |
| provider 运行时注册状态 | 否 | 只信 yml，不信 `llm` 注册表 |
| API key / 能力标记 | 否 | 不检查 `apiKeyEnv`、上下文长度、是否支持 reasoning |
| 可用资源/运行模式 | 否 | 不区分 desktop/web/headless |
| 会话级模型 | 否 | 用 `agentDefaultModel`（进程默认），不是会话当前模型 |
| 配置文件内容 | 是 | 唯一真正生效的维度 |

异常回退：模板 404、空文本 400、无模型 409、`llm` 不可用 503、模型报错 502；
`fast` 通道遇 `NO_ADAPTER|UNSUPPORTED_REASONING_EFFORT|unknown provider` 时回退会话模型（`host.js:389-396`）。
**用户所选模型失败时没有回退**——只把错误抛给 UI，这是有意的（避免静默换模型），但需要可见提示。

## 三、风险点与待验证项

| # | 风险 | 证据 | 严重度 |
|---|---|---|---|
| R1 | 解析面窄，4 种常见 YAML 写法静默空列表 | audit 输出 | 高 |
| R2 | 抓取第一个 `providers:` 块，串到别的插件 | audit：`gamma/m-9` | 高 |
| R3 | 只列不验：provider 声明但未注册/无 key 仍可选，直到 `/optimize` 才 502 | `host.js:323`、`:599` | 中高 |
| R4 | 「跟随会话模型」名不副实：读的是进程默认模型，不是会话模型 | `host.js:332-343`（待验证会话级 API 是否存在） | 中 |
| R5 | 选择只存 `{provider, model}`，`reasoningEffort` 丢失 | `host.js:170-174`、`:601` | 低 |
| R6 | 缓存按 mtime+size 判新旧，2 秒内同尺寸改写会读到旧值；无 watch | `host.js:148-149` | 低 |
| R7 | 写配置无锁、无只读兜底，只读 profile 下 `POST /config` 直接 500 | `host.js:185-191` | 中 |
| R8 | 客户端拉取失败被吞成空列表，下拉只变灰，用户不知道原因 | `client.js:1092-1104` | 中 |
| R9 | 与 llm-pi-ai 私有 schema 强耦合，换 LLM 插件即失效 | `host.js:141` | 高（可移植性主因） |
| R10 | 测试只有假 ctx 单形态，无矩阵 | `test/routes.mjs`、`test/page.mjs` | 中 |

待验证项：

- 会话级模型 API（`agent.model.current()` / `ctx.get('agent')`）在本机是否可达；可达则 R4 可修。
- provider 未注册时 `llm.listModels` / `llm.stream` 的实际报错文本，用于把 R3 的失败前置。
- web profile 下 `DSH_PROFILE_DIR` 与 desktop 是否共享 yml（决定选项是否跨 host 一致）。

## 四、删除可行性

**可行，且成本低。** 该功能是纯增量：客户端一个 `<select>` + 两条路由分支 + 选择链的一个分支。

- 影响范围：`src/client.js`（select、`pickModel`、`models` 状态、i18n 键、`.pod-model` CSS）、
  `src/host.js`（`/models`、`POST /config` 的 `optimizeModel`、`currentModel` 的 selected 分支、`parseProviders`/`availableModels`）、
  `test/routes.mjs`（12 项）、`test/page.mjs`（6 项）、README 一节。
- 替代方案：
  A. 保留 UI，但改为「手动填 provider/model」（不依赖任何 yml 形态，可移植性最好，校验放在首次调用失败后）；
  B. 数据源改为运行时注册表（`await llm.listModels(provider)` 包在 try/catch 内），可移植性最好，但要逐个 provider 试，且必须严防 async 逃逸；
  C. 直接删除，回到「跟随会话模型 + 不可思考走 off 通道」两条路径。
- 迁移：JSON 里已有的 `optimizeModel` 保留但忽略（不清理用户数据）；UI 与路由一起下线。
- 回滚：`dist` 保留备份（`index.orig.mjs`），删除提交可整体 revert；无数据迁移。

## 五、最终建议

1. **不要按「已通过可移植性」对外宣称**。当前是「单宿主、单插件、标准 YAML」可用。
2. 短期必做三件（不改架构，1–2 小时）：解析失败/空列表给出可见状态（R1/R8）；选中项首次调用失败自动置 `stale` 并提示（R3）；文案标清作用域「本 profile」。
3. 中期二选一：要做成可移植功能 → 走方案 B（运行时注册表，async 安全）；不打算跨宿主 → 保留现状并在 README 写明前提（R9）。
4. 删除只在「确认不做跨宿主」且「用户不使用」时考虑；它不构成宿主崩溃面（R3 之前的 `/inspect` 才是），删除的收益主要在减少维护面。

---

## 修订（2026-12-04 晚，改动后状态）

- R1/R2 已修：改用 `js-yaml` 真解析，按 `id: llm-pi-ai` 定位 providers 条目；
  块状 / inline / flow+引号键 / 锚点 / `- insert:` 嵌套 / BOM+CRLF / 字符串模型全部通过。
- 解析失败不再静默：`GET /models` 返回 `error`（找不到文件 / 解析失败 / 没找到 llm-pi-ai），页面红字显示。
- R3 缓解：模型调用失败后 `/models.invalid` 带上该项，页面提示「调用失败过」。
- R8 已修：客户端拉取失败不再吞成空下拉。
- 回归：`test/portability.mjs` 39 项全过；`routes 48/48`、`page 32/32`；unhandledRejection 计数 0。
- 仍未验证：web / headless 宿主实机、DSH 版本矩阵（本机只有 desktop 一种可跑），见 `FIXPLAN-risks.md` R10。

