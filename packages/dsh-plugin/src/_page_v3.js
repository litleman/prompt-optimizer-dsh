      const PALETTE_KEY = 'pod-palette';
      const DENSITY_KEY = 'pod-density';
      const POD_PALETTES = [
        { id: 'slate', zh: '跟随主题', en: 'Theme', dot: '#0f766e' },
        { id: 'brand', zh: '靛蓝', en: 'Indigo', dot: '#4f46e5' },
        { id: 'warm', zh: '琥珀', en: 'Amber', dot: '#a2561a' },
      ];
      const POD_DENSITIES = [
        { id: 'compact', zh: '紧凑', en: 'Compact' },
        { id: 'cozy', zh: '适中', en: 'Cozy' },
        { id: 'relaxed', zh: '宽松', en: 'Roomy' },
      ];

      // 每个分节一句用途说明：团队里没被口头教过的人也知道该点哪一块。
      const POD_GROUP_DESC = {
        userOptimize: { zh: '改写你输入框里的那句话：补对象、补约束、去含糊。', en: 'Rewrite the line you type: add the-object, constraints, drop vagueness.' },
        optimize: { zh: '面向 Agent 的系统提示词：角色、边界、输出格式一次说清。', en: 'System prompts for agents: role, boundaries, output format.' },
        iterate: { zh: '在已有提示词上继续收敛，保留你已经满意的部分。', en: 'Converge on an existing prompt without losing what works.' },
        conversationMessageOptimize: { zh: '只改一轮对话里的某条消息，不动整段上下文。', en: 'Polish a single conversation message, leave the rest alone.' },
        text2imageOptimize: { zh: '把一句画面描述补成能出图的提示词：主体、风格、镜头、光。', en: 'Turn a scene description into an image prompt: subject, style, lens, light.' },
        image2imageOptimize: { zh: '基于参考图改写：明确保留什么、换掉什么。', en: 'Rewrite against a reference image: keep this, change that.' },
        multiimageOptimize: { zh: '多图或图集场景，要求几张图之间保持一致。', en: 'Multi-image sets that must stay consistent.' },
        imageIterate: { zh: '在图生图结果上继续微调，不是从零重写。', en: 'Iterate on an image result instead of starting over.' },
        'image-prompt-composition': { zh: '把多个片段拼成一条完整图像提示词。', en: 'Compose fragments into one image prompt.' },
        'image-prompt-migration': { zh: '把一条图像提示词迁移到别的风格或模型。', en: 'Migrate an image prompt to another style or model.' },
        videoOptimize: { zh: '视频提示词：镜头、时长、运动、转场。', en: 'Video prompts: shot, length, motion, transition.' },
        videoIterate: { zh: '在已有视频脚本上继续改，保留镜头语言。', en: 'Keep evolving a video script, preserve its language.' },
        'video-prompt-composition': { zh: '把分镜片段拼成完整的视频提示词。', en: 'Compose shot fragments into a full video prompt.' },
        contextUserOptimize: { zh: '带上下文改写用户侧提示词，保持与上文衔接。', en: 'Rewrite the user side with context kept in view.' },
        contextSystemOptimize: { zh: '带上下文改写系统侧提示词，和既有角色设定对齐。', en: 'Rewrite the system side in line with existing role settings.' },
        contextIterate: { zh: '带上下文的迭代：只改需要改的那部分。', en: 'Context-aware iteration: touch only what must change.' },
        evaluation: { zh: '给提示词打分、找漏洞、做 A/B 对比。', en: 'Score prompts, find gaps, run A/B comparisons.' },
        'variable-extraction': { zh: '从提示词里抽出变量，做成可复用的占位符。', en: 'Pull variables out into reusable placeholders.' },
        'variable-value-generation': { zh: '为已有变量批量生成合理取值。', en: 'Generate sensible values for existing variables.' },
      };

      const POD_COPY = {
        zh: {
          paletteLabel: '配色',
          densityLabel: '密度',
          retry: '重试',
          skeleton: '正在读取模板…',
          emptyTitle: '这套语言下没有模板',
          emptyText: '上游模板是成对提供的（中文版 + 英文版）。切到另一种语言就能看到对应的那一半。',
          emptyAction: '切到英文',
          emptyActionBack: '切回中文',
          overrideChip: '处本地覆盖',
          buildChip: 'build',
          defaultHint: '当前默认',
          setBusy: '设置中…',
          editorSaveBusy: '保存中…',
          modelChip: '模型',
        },
        en: {
          paletteLabel: 'Palette',
          densityLabel: 'Density',
          retry: 'Retry',
          skeleton: 'Loading templates…',
          emptyTitle: 'No templates in this language',
          emptyText: 'Upstream ships every template as a pair (Chinese + English). Switch language to see the other half.',
          emptyAction: 'Switch to Chinese',
          emptyActionBack: 'Switch to English',
          overrideChip: ' local overrides',
          buildChip: 'build',
          defaultHint: 'current default',
          setBusy: 'Saving…',
          editorSaveBusy: 'Saving…',
          modelChip: 'Model',
        },
      };

      const readPref = (key, allowed, fallback) => {
        try {
          const saved = window.localStorage.getItem(key);
          return allowed.indexOf(saved) >= 0 ? saved : fallback;
        } catch (error) {
          return fallback;
        }
      };

      const writePref = (key, value) => {
        try {
          window.localStorage.setItem(key, value);
        } catch (error) {
          /* 隐私模式写不进去就只在本次会话生效 */
        }
      };

      // DSH 主题是手动切换的，prefers-color-scheme 不可靠：直接读宿主底色的亮度。
      const detectTheme = () => {
        if (typeof document === 'undefined' || !document.body) return 'light';
        const raw = String(getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-base') || '').trim();
        let r = 255;
        let g = 255;
        let b = 255;
        const hex = raw.match(/^#([0-9a-f]{6})$/i);
        if (hex) {
          const n = parseInt(hex[1], 16);
          r = (n >> 16) & 255;
          g = (n >> 8) & 255;
          b = n & 255;
        } else {
          const rgb = raw.match(/(\d+)\D+(\d+)\D+(\d+)/);
          if (!rgb) return 'light';
          r = Number(rgb[1]);
          g = Number(rgb[2]);
          b = Number(rgb[3]);
        }
        const lin = (v) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) < 0.35 ? 'dark' : 'light';
      };

      const modelText = (model) => {
        if (!model) return '';
        if (typeof model === 'string') return model;
        if (model.provider && model.model) return model.provider + ' / ' + model.model;
        return model.model || model.provider || '';
      };

      function SettingsPage() {
        const [lang, setLangState] = useState(readLang);
        const [palette, setPaletteState] = useState(() => readPref(PALETTE_KEY, POD_PALETTES.map((p) => p.id), 'slate'));
        const [density, setDensityState] = useState(() => readPref(DENSITY_KEY, POD_DENSITIES.map((d) => d.id), 'cozy'));
        const [theme, setTheme] = useState(detectTheme);
        const [data, setData] = useState(null);
        const [config, setConfig] = useState(null);
        const [error, setError] = useState('');
        const [editing, setEditing] = useState(null);
        const [draft, setDraft] = useState('');
        const [busy, setBusy] = useState('');
        const [attempt, setAttempt] = useState(0);

        useEffect(() => {
          let alive = true;
          setError('');
          Promise.all([get('/templates'), get('/config')])
            .then(([list, conf]) => {
              if (!alive) return;
              setData(list);
              setConfig(conf);
            })
            .catch((err) => {
              if (alive) setError(String((err && err.message) || err));
            });
          return () => {
            alive = false;
          };
        }, [attempt]);

        useEffect(() => {
          setTheme(detectTheme());
        }, [palette]);

        const t = POD_TEXT[lang];
        const copy = POD_COPY[lang];

        const pickLang = (next) => {
          setLangState(next);
          writeLang(next);
        };
        const pickPalette = (next) => {
          setPaletteState(next);
          writePref(PALETTE_KEY, next);
        };
        const pickDensity = (next) => {
          setDensityState(next);
          writePref(DENSITY_KEY, next);
        };

        const templates = Array.isArray(data && data.templates) ? data.templates : [];
        const currentDefault = (config && config.defaultTemplateId) || (data && (data.default || data.defaultTemplateId)) || '';
        const model = modelText((data && data.model) || (config && config.model));
        const build = (data && data.build) || '';
        const overrides = templates.filter((item) => item.hasOverride).length;
        const sections = [];
        const order = POD_TYPE_ORDER.slice();
        const bucket = {};
        templates.forEach((item) => {
          if (item.language !== lang) return;
          const type = item.type || '';
          if (!bucket[type]) bucket[type] = [];
          bucket[type].push(item);
        });
        order.forEach((type) => {
          if (bucket[type] && bucket[type].length) sections.push({ type, label: (POD_GROUPS.find((g) => g.type === type) || {}), items: bucket[type] });
        });
        Object.keys(bucket).forEach((type) => {
          if (order.indexOf(type) >= 0) return;
          sections.push({ type, label: POD_GROUP_OTHER, items: bucket[type] });
        });
        const shown = sections.reduce((sum, section) => sum + section.items.length, 0);

        const setDefault = (key) => {
          setBusy('default:' + key);
          post('/config', { defaultTemplateId: key })
            .then((next) => {
              setConfig(next);
              setBusy('');
            })
            .catch((err) => {
              setBusy('');
              setError(String((err && err.message) || err));
            });
        };

        const openEditor = (key) => {
          setEditing({ key, name: (templates.find((item) => item.id === key) || {}).name || key, busy: false });
          setDraft('');
          get('/template?id=' + encodeURIComponent(key))
            .then((res) => {
              const messages = (res && res.template && res.template.messages) || [];
              const text = messages
                .map((message) => '[' + message.role + ']\n' + message.content)
                .join('\n---\n');
              setDraft(text);
            })
            .catch((err) => {
              setEditing(null);
              setError(String((err && err.message) || err));
            });
        };

        const saveEditor = () => {
          if (!editing) return;
          const messages = draft
            .split(/^---$/m)
            .map((chunk) => chunk.trim())
            .filter(Boolean)
            .map((chunk) => {
              const match = chunk.match(/^\[(system|user|assistant)\]\s*\n?/);
              if (!match) return { role: 'user', content: chunk };
              return { role: match[1], content: chunk.slice(match[0].length).trim() };
            });
          setEditing(Object.assign({}, editing, { busy: true }));
          post('/template', { id: editing.key, messages })
            .then(() => {
              setEditing(null);
              setAttempt((n) => n + 1);
              showToast(t.saved);
            })
            .catch((err) => {
              setEditing(Object.assign({}, editing, { busy: false }));
              setError(String((err && err.message) || err));
            });
        };

        const resetTemplate = (key) => {
          setBusy('reset:' + key);
          post('/template/reset', { id: key })
            .then(() => {
              setBusy('');
              setAttempt((n) => n + 1);
              showToast(t.reset);
            })
            .catch((err) => {
              setBusy('');
              setError(String((err && err.message) || err));
            });
        };

        const seg = (items, value, onPick, label) =>
          h(
            'div',
            { className: 'pod-seg', role: 'group', 'aria-label': label },
            items.map((item) =>
              h(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  className: 'pod-seg-btn',
                  'aria-pressed': value === item.id,
                  onClick: () => onPick(item.id),
                },
                lang === 'en' ? item.en : item.zh,
              ),
            ),
          );

        const field = (label, control) =>
          h('div', { className: 'pod-field' }, h('span', { className: 'pod-field-label' }, label), control);

        const card = (item) => {
          const isDefault = item.id === currentDefault;
          return h(
            'button',
            {
              key: item.id,
              type: 'button',
              className: 'pod-card' + (isDefault ? ' is-default' : ''),
              'aria-pressed': isDefault,
              onClick: () => setDefault(item.id),
            },
            h(
              'span',
              { className: 'pod-card-name' },
              h('span', { title: item.name }, item.name),
              isDefault ? h('span', { className: 'pod-badge' }, t.defaultTag) : null,
              !isDefault && item.hasOverride ? h('span', { className: 'pod-badge is-quiet' }, t.overrideTag) : null,
            ),
            item.description ? h('span', { className: 'pod-card-desc' }, item.description) : null,
            h(
              'span',
              { className: 'pod-card-foot' },
              h(
                'span',
                {
                  className: 'pod-btn',
                  role: 'button',
                  tabIndex: 0,
                  onClick: (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    openEditor(item.id);
                  },
                  onKeyDown: (event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    event.stopPropagation();
                    openEditor(item.id);
                  },
                },
                t.edit,
              ),
              item.hasOverride
                ? h(
                    'span',
                    {
                      className: 'pod-btn',
                      role: 'button',
                      tabIndex: 0,
                      onClick: (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        resetTemplate(item.id);
                      },
                    },
                    t.revert,
                  )
                : null,
            ),
          );
        };

        const header = h(
          'header',
          { className: 'pod-top' },
          h(
            'div',
            { className: 'pod-top-main' },
            h('h1', { className: 'pod-title' }, t.title),
            h('p', { className: 'pod-lede' }, t.sub),
          ),
          h(
            'div',
            { className: 'pod-tools' },
            field(
              copy.paletteLabel,
              h(
                'div',
                { className: 'pod-swatches', role: 'group', 'aria-label': copy.paletteLabel },
                POD_PALETTES.map((item) =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      className: 'pod-swatch',
                      'aria-pressed': palette === item.id,
                      'aria-label': item[lang],
                      title: item[lang],
                      onClick: () => pickPalette(item.id),
                    },
                    h('i', { style: { background: item.dot } }),
                  ),
                ),
              ),
            ),
            field(copy.densityLabel, seg(POD_DENSITIES, density, pickDensity, copy.densityLabel)),
            field(
              t.langLabel,
              seg(
                [
                  { id: 'zh', zh: '中文', en: '中文' },
                  { id: 'en', zh: 'EN', en: 'EN' },
                ],
                lang,
                pickLang,
                t.langLabel,
              ),
            ),
          ),
        );

        const status = h(
          'div',
          { className: 'pod-status' },
          h('span', { className: 'pod-chip' }, copy.modelChip, h('b', null, model || t.modelMissing)),
          h('span', { className: 'pod-chip' }, t.templates, h('b', null, String(shown)), t.unit),
          overrides ? h('span', { className: 'pod-chip' }, h('b', null, String(overrides)), copy.overrideChip) : null,
          build ? h('span', { className: 'pod-chip is-muted' }, h('b', null, copy.buildChip + ' ' + build)) : null,
        );

        let main = null;
        if (error) {
          main = h(
            'div',
            { className: 'pod-state is-error' },
            h('p', { className: 'pod-state-title' }, t.readFail.replace(/[:：]\s*$/, '')),
            h('p', { className: 'pod-state-text' }, error),
            h('button', { type: 'button', className: 'pod-btn is-primary', onClick: () => setAttempt((n) => n + 1) }, copy.retry),
          );
        } else if (!data) {
          main = h(
            'div',
            null,
            h('p', { className: 'pod-empty' }, copy.skeleton),
            h(
              'div',
              { className: 'pod-grid' },
              [0, 1, 2, 3, 4, 5].map((index) => h('div', { key: index, className: 'pod-skel' })),
            ),
          );
        } else if (!sections.length) {
          main = h(
            'div',
            { className: 'pod-state' },
            h('p', { className: 'pod-state-title' }, copy.emptyTitle),
            h('p', { className: 'pod-state-text' }, copy.emptyText),
            h(
              'button',
              { type: 'button', className: 'pod-btn', onClick: () => pickLang(lang === 'zh' ? 'en' : 'zh') },
              lang === 'zh' ? copy.emptyAction : copy.emptyActionBack,
            ),
          );
        } else {
          main = sections.map((section) =>
            h(
              'section',
              { key: section.type, className: 'pod-section' },
              h(
                'div',
                { className: 'pod-sec-head' },
                h('h2', { className: 'pod-sec-title' }, section.label[lang] || section.label.zh || section.type),
                h('span', { className: 'pod-sec-count' }, String(section.items.length)),
              ),
              POD_GROUP_DESC[section.type] ? h('p', { className: 'pod-sec-desc' }, POD_GROUP_DESC[section.type][lang]) : null,
              h('div', { className: 'pod-grid' }, section.items.map(card)),
            ),
          );
        }

        const editor = editing
          ? h(
              'div',
              { className: 'pod-editor', role: 'dialog', 'aria-label': t.editorTitle + editing.name },
              h(
                'div',
                { className: 'pod-editor-head' },
                h(
                  'span',
                  { className: 'pod-editor-title', title: editing.name },
                  t.editorTitle + editing.name,
                  h('span', { className: 'pod-editor-note' }, t.editorNote),
                ),
              ),
              h('textarea', {
                value: draft,
                spellCheck: false,
                'aria-label': t.editorTitle + editing.name,
                onChange: (event) => setDraft(event.target.value),
              }),
              h('p', { className: 'pod-editor-hint' }, t.editorHint),
              h(
                'div',
                { className: 'pod-editor-actions' },
                h('button', { type: 'button', className: 'pod-btn', onClick: () => setEditing(null) }, t.cancel),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'pod-btn is-primary',
                    disabled: Boolean(editing.busy),
                    onClick: saveEditor,
                  },
                  editing.busy ? copy.editorSaveBusy : t.save,
                ),
              ),
            )
          : null;

        return h(
          'div',
          {
            className: 'pod-root',
            'data-pod-theme': theme,
            'data-pod-palette': palette,
            'data-pod-density': density,
          },
          header,
          h('div', { className: 'pod-body' }, status, main),
          editor,
        );
      }
