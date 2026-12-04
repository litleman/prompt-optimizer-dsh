"""给「优化模型」下拉框补文案、状态与渲染；改动全部集中在本脚本，可重复执行。"""
import re
from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
t = p.read_text(encoding="utf-8")

# 1) 文案：中文
zh_anchor = "          modelChip: '模型 · ',"
zh_new = (
    "          modelChip: '优化模型',\n"
    "          modelUnset: '未选择',\n"
    "          modelStale: '上次选择的 {name} 已不可用，请重新选择',\n"
    "          modelSession: '会话模型',\n"
    "          modelSaveFailed: '保存失败：',"
)
assert zh_anchor in t
if "modelUnset" not in t:
    t = t.replace(zh_anchor, zh_new, 1)

en_anchor = "          modelChip: 'Model · ',"
en_new = (
    "          modelChip: 'Optimize model',\n"
    "          modelUnset: 'Not selected',\n"
    "          modelStale: 'Previously selected {name} is unavailable, pick again',\n"
    "          modelSession: 'Session model',\n"
    "          modelSaveFailed: 'Save failed: ',"
)
assert en_anchor in t
if "modelUnset: 'Not selected'" not in t:
    t = t.replace(en_anchor, en_new, 1)

# 2) 状态
state_anchor = "        const [attempt, setAttempt] = useState(0);"
state_new = state_anchor + "\n        const [models, setModels] = useState(null);\n        const [pickBusy, setPickBusy] = useState(false);"
if "const [models, setModels]" not in t:
    t = t.replace(state_anchor, state_new, 1)

# 3) 拉取可用模型
effect_anchor = """        useEffect(() => {
          setSystemTheme(detectTheme());
        }, [appearance, palette]);"""
models_effect = """        useEffect(() => {
          let alive = true;
          get('/models')
            .then((list) => {
              if (alive) setModels(list);
            })
            .catch(() => {
              if (alive) setModels({ options: [], selected: null, stale: null, session: null });
            });
          return () => {
            alive = false;
          };
        }, [attempt, pickBusy]);

""" + effect_anchor
if "get('/models')" not in t:
    assert effect_anchor in t
    t = t.replace(effect_anchor, models_effect, 1)

# 4) 选择处理器（放在 pickThink 之后）
think_anchor = """        const pickThink = (next) => {
          const on = next === 'on';
          setThink(on);
          writeThink(on);
        };"""
pick_block = think_anchor + """

        // 只在用户主动选择时保存；未选择就是未配置，不做任何默认兜底。
        const pickModel = (event) => {
          const key = String(event.target.value || '');
          const options = (models && models.options) || [];
          const next = key ? options.filter((one) => one.provider + '/' + one.model === key)[0] : null;
          setPickBusy(true);
          post('/config', { optimizeModel: next ? { provider: next.provider, model: next.model } : null })
            .then((saved) => {
              setModels((prev) => Object.assign({}, prev || {}, { selected: saved.optimizeModel, stale: null }));
              setConfig((prev) => Object.assign({}, prev || {}, { optimizeModel: saved.optimizeModel }));
            })
            .catch((err) => report('error', 'save optimizeModel failed: ' + String((err && err.message) || err)))
            .then(() => setPickBusy(false))
            .catch(() => setPickBusy(false));
        };"""
if "const pickModel = (event)" not in t:
    t = t.replace(think_anchor, pick_block, 1)

# 5) 渲染：状态行里的「模型」chip 换成下拉框
render_anchor = "            h('span', { className: 'pod-chip' }, copy.modelChip, h('b', null, model || t.modelMissing)),"
render_new = """            h('span', { className: 'pod-model' },
              h('label', { className: 'pod-field-label', htmlFor: 'pod-model-select' }, copy.modelChip),
              h('select', {
                id: 'pod-model-select',
                className: 'pod-select' + (chosenKey ? '' : ' is-empty'),
                value: chosenKey,
                disabled: pickBusy || !modelOptions.length,
                onChange: pickModel,
              },
                h('option', { value: '' }, copy.modelUnset),
                modelOptions.map((one) => h('option', {
                  key: one.provider + '/' + one.model,
                  value: one.provider + '/' + one.model,
                }, one.label + ' · ' + one.provider)),
              ),
            ),
            staleModel ? h('span', { className: 'pod-stale' }, String(copy.modelStale).replace('{name}', staleModel.provider + '/' + staleModel.model)) : null,
            sessionLabel ? h('span', { className: 'pod-session' }, copy.modelSession + '：' + sessionLabel) : null,"""
render_lines = t.splitlines(keepends=True)
render_idx = next(i for i, line in enumerate(render_lines) if "copy.modelChip, h('b', null, model" in line)
indent = render_lines[render_idx][: len(render_lines[render_idx]) - len(render_lines[render_idx].lstrip())]
if "id: 'pod-model-select'" not in t:
    block = (
        indent + "h('span', { className: 'pod-model' },\n"
        + indent + "  h('label', { className: 'pod-field-label', htmlFor: 'pod-model-select' }, copy.modelChip),\n"
        + indent + "  h('select', {\n"
        + indent + "    id: 'pod-model-select',\n"
        + indent + "    className: 'pod-select' + (chosenKey ? '' : ' is-empty'),\n"
        + indent + "    value: chosenKey,\n"
        + indent + "    disabled: pickBusy || !modelOptions.length,\n"
        + indent + "    onChange: pickModel,\n"
        + indent + "  },\n"
        + indent + "    h('option', { value: '' }, copy.modelUnset),\n"
        + indent + "    modelOptions.map((one) => h('option', {\n"
        + indent + "      key: one.provider + '/' + one.model,\n"
        + indent + "      value: one.provider + '/' + one.model,\n"
        + indent + "    }, one.label + ' \u00b7 ' + one.provider)),\n"
        + indent + "  ),\n"
        + indent + "),\n"
        + indent + "staleModel ? h('span', { className: 'pod-stale' }, String(copy.modelStale).replace('{name}', staleModel.provider + '/' + staleModel.model)) : null,\n"
        + indent + "sessionLabel ? h('span', { className: 'pod-session' }, copy.modelSession + '\uff1a' + sessionLabel) : null,\n"
    )
    render_lines[render_idx] = block
    t = "".join(render_lines)


# 6) 渲染前算好 selected / stale / session
calc_anchor = "        const build = (data && data.build) || '';"
calc_new = """        const modelOptions = (models && models.options) || [];
        const chosen = (models && models.selected) || (config && config.optimizeModel) || null;
        const chosenKey = chosen ? chosen.provider + '/' + chosen.model : '';
        const staleModel = models ? models.stale : null;
        const sessionLabel = modelText((models && models.session) || (config && config.model));
""" + calc_anchor
if "const modelOptions =" not in t:
    assert calc_anchor in t
    t = t.replace(calc_anchor, calc_new, 1)

# 7) 样式
css_anchor = "      '.pod-chip.is-muted{border-style:dashed}',"
css_new = css_anchor + """
      '.pod-model{display:inline-flex;align-items:center;gap:8px;flex:none}',
      '.pod-model .pod-field-label{font-size:11px;color:var(--pod-fg3);letter-spacing:.02em}',
      '.pod-select{height:26px;min-width:190px;max-width:260px;padding:0 8px;border:1px solid var(--pod-line2);border-radius:7px;background:var(--pod-layer1);color:var(--pod-fg);font:inherit;font-size:12px}',
      '.pod-select.is-empty{color:var(--pod-fg3)}',
      '.pod-select:disabled{opacity:.6}',
      '.pod-select:hover:not(:disabled){border-color:var(--pod-line3)}',
      '.pod-stale{font-size:11px;color:#a2461a}',
      '.pod-session{font-size:11px;color:var(--pod-fg3)}',"""
if "'.pod-model{" not in t:
    assert css_anchor in t
    t = t.replace(css_anchor, css_new, 1)

p.write_text(t, encoding="utf-8")
print("client patched; models state:", "const [models, setModels]" in t, "| select:", "pod-model-select" in t)
