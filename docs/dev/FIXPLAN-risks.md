# 「优化模型」其余风险 · 拟解决方案

对应 `REVIEW-model-select.md` 的风险表。R1/R2 已在 2026-12-04 修复（`js-yaml` 真解析 + 按插件 id 定位），
可移植性回归见 `packages/dsh-plugin/test/portability.mjs`（39 项）。

| # | 风险 | 现状 | 拟方案 | 工作量 | 验证 |
|---|---|---|---|---|---|
| R3 | 只列不验：模型声明了但实际调不通仍可选 | 已缓解：调用失败后写入进程内 `invalidSelections`，`/models` 返回 `invalid`，页面提示「调用失败过」 | 根治方案 B：选定后**首次调用失败即自动回 `stale` 并保持用户选择**（已做），另加「测试这个模型」按钮，发一个 8 token 的探活请求 | 0.5–1h | `test/portability.mjs`「失败的选择被记为 invalid」 |
| R4 | 「跟随会话模型」名不副实：读的是 `agentDefaultModel`（进程默认） | 未改 | 先验证会话级 API（`ctx.get('agent')?.model?.current()` 或等价）是否存在；存在则 `sessionModel()` 依次试会话 → 默认；不存在则**把文案改成「默认模型」**，不再声称会话级 | 0.5h（验证）+ 0.5h（改） | 在会话里切模型后看 `/models.session` 是否跟着变 |
| R5 | 选择只存 `{provider, model}`，`reasoningEffort` 丢失 | 未改 | 从 yml 的 `models[].reasoningEfforts` 读可用档位，选择时一并存 `reasoningEffort`；无档位则不写（沿用 provider 默认） | 1h | 断言 `llm.stream` 收到的请求带档位 |
| R6 | 缓存按 mtime+size（+ino）判新，2 秒窗口内同尺寸改写会读旧值 | 部分改（加了 ino） | 文件只有几十 KB：**去掉 TTL，按 mtime+size+ino 变化才重读**；或 `fs.watch` 监听 profile 目录 | 0.3h | 连续两次不同内容、同尺寸写入后 `/models` 立即变化 |
| R7 | 写配置无锁、只读 profile 下 500 | 未改 | `writeConfig` 包 try/catch → 返回 400/503 带原因；多实例用「读前记 mtime，写前比对」做乐观锁；只读时提示"profile 不可写" | 0.5h | 只读目录下 POST 返回 4xx 而不是 500 |
| R8 | 客户端拉取失败被吞成空下拉 | 已修：`.catch` 写入 `modelNoList` 文案，状态行红字显示 | 补：失败时「重试」按钮（复用现有 `attempt` 计数） | 0.2h | `test/page.mjs` 加一条断言 |
| R9 | 与 `llm-pi-ai` 私有 schema 强耦合，换 LLM 插件即失效 | 已缓解：找不到 `llm-pi-ai` 时明确提示，并退回列出其它插件的 providers | 根治方案 B：数据源改为**运行时注册表**（逐个 provider `await llm.listModels(p)` 包 try/catch）；或抽一层 `providersAdapter`，按插件 id 注册取数策略 | 2–3h | 换 plugin id 的夹具 + 假 llm 注册表 |
| R10 | 测试只有假 ctx 单形态 | 已补 `test/portability.mjs`（39 项，覆盖 YAML 形态/宿主状态/回退/无 unhandledRejection） | 补宿主矩阵：web profile 与 headless 各起一次，断言 `/models` 与 `/optimize` 行为一致；版本矩阵需另存旧版 asar | 1–2h | 三宿主各跑一遍同套断言 |

## 第二轮（2026-12-04 晚，全功能可移植性）

用户要求「对所有功能进行移植性问题的修复」。已落地的 11 项见 `packages/dsh-plugin/PORTABILITY.md`，摘要：

- profile 路径三级回退（`DSH_PROFILE_DIR` → `DSH_HOME/DSH_PROFILE_NAME` → `os.homedir()/.dsh`）——R6 之外的宿主形态。
- 配置读：剥 BOM、坏 JSON 报 `configError` 并改名 `.corrupt-*`；写：promise 链串行化——R7 的上半场。
- 请求体 2MB 上限（413）；日志 2MB 滚 `.log.1` 并先建目录。
- 不思考通道不再硬编码 provider（从配置清单找 → 任意 `*nothink*` → 退回会话模型）——R9 的运行时兜底。
- 模型流 120s 超时（`PO_STREAM_TIMEOUT_MS`）；`/templates` 在 core 导出形态变化时报错而不是显示 0 套。
- 客户端请求走 `document.baseURI`，支持 `/dsh/` 这类子路径部署。

仍未验证：web/headless 实机、DSH 版本矩阵、模板 id 迁移（core 改 id 时覆盖会变孤儿，方案见 PORTABILITY.md「已知限制」）。

## 优先级建议

1. 必做（低风险高收益）：R7（4xx 语义）、R6（去 TTL）、R8 重试按钮、R4 文案先诚实化。
2. 值得做：R5 档位、R4 会话级（取决于 API 是否存在）。
3. 结构性改造（方案 B）：R3 探活 + R9 运行时注册表，建议合并成一次"数据源可插拔"改造，单独排期。

## 不建议做的

- 为了"验证模型可用"而在请求路径里同步调用 async 服务（上次宿主崩溃正是这个形态）。
- 自动把失效选择替换成默认模型：会静默改变用户意图，现行"提示 + 保持未选择"更安全。

## 本次可移植性改造的代价

- 新增依赖 `js-yaml@4.3.2`（打进 bundle，host 从 753KB → 856KB）。
- 解析逻辑从 60 行手写状态机换成 YAML 解析器 + 条目定位，代码更短但语义严格：
  非法的 YAML（如 tab 缩进）现在会**报错**而不是猜着解析。
