const $ = (id) => document.getElementById(id);
const state = { messages: [], modelIds: [], pendingImages: [], pendingFiles: [] };
let requestInProgress = false;

// Chat drafts and pending uploads are kept in memory only. Provider keys never enter exports.
const drafts = new Map();
let renderingHistory = false;
function stashDraft() {
  window.rememberPosition?.();
  if (!activeSessionId) return;
  const value = $('prompt').value;
  if (value || state.pendingImages.length || state.pendingFiles.length)
    drafts.set(activeSessionId, { value, images: state.pendingImages, files: state.pendingFiles });
  else drafts.delete(activeSessionId);
}
function loadDraft() {
  const draft = drafts.get(activeSessionId);
  $('prompt').value = draft?.value || '';
  state.pendingImages = draft?.images || [];
  state.pendingFiles = draft?.files || [];
  photoFeedback('');
  $('dismissFailedPhoto').hidden = true;
  $('sendWarning').hidden = true;
  renderPendingImages();
  window.fitPrompt?.();
}
function notify(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => ($('notice').hidden = true), 3500);
}

const SAVE_KEY = 'momo_api_chat_v5_settings';
const CHAT_KEY = 'momo_api_chat_v5_history';
const CONFIG_FIELDS = [
  'apiMode',
  'aspectRatio',
  'imageSize',
  'modelSelect',
  'manualModel',
  'historyDepth',
  'responseAPI',
  'temperature',
  'maxTokens',
  'systemPrompt',
];
// API 地址与 Key 为全局设置；调用模式、模型和生成参数按会话独立保存。
const SESSION_CONFIG_FIELDS = [
  'apiMode',
  'aspectRatio',
  'imageSize',
  'historyDepth',
  'responseAPI',
  'temperature',
  'maxTokens',
  'systemPrompt',
];
const PROVIDER_STORE_KEY = 'momo_ai_studio_providers_v18';
const PROVIDER_DEFAULTS = {
  active: 'grsai',
  profiles: {
    momo: { baseUrl: 'https://api.momoapi.icu/v1', apiKey: '' },
    grsai: { baseUrl: 'https://grsai.dakka.com.cn', apiKey: '', node: 'china' },
  },
};
let providerConfig = null;
function readProviderConfig() {
  try {
    const x = JSON.parse(safeStoreGet(PROVIDER_STORE_KEY) || 'null');
    if (x && x.profiles)
      return {
        active: x.active === 'momo' ? 'momo' : 'grsai',
        profiles: {
          momo: { ...PROVIDER_DEFAULTS.profiles.momo, ...(x.profiles.momo || {}) },
          grsai: { ...PROVIDER_DEFAULTS.profiles.grsai, ...(x.profiles.grsai || {}) },
        },
      };
  } catch (e) {}
  return JSON.parse(JSON.stringify(PROVIDER_DEFAULTS));
}
function persistProviderConfig() {
  if (!providerConfig) return;
  // API Key is deliberately isolated from all export/backup structures.
  if (!safeStoreSet(PROVIDER_STORE_KEY, JSON.stringify(providerConfig)))
    $('saveNote').textContent = '无法在本机保存连接，请检查浏览器存储空间。';
}
function saveProviderProfile() {
  if (!providerConfig) return;
  const id = providerConfig.active,
    profile = providerConfig.profiles[id];
  profile.baseUrl = $('baseUrl').value.trim() || profile.baseUrl;
  profile.apiKey = $('apiKey').value;
  if (id === 'grsai') {
    profile.node = $('grsaiNode').value;
    profile.baseUrl = profile.node === 'global' ? 'https://grsaiapi.com' : 'https://grsai.dakka.com.cn';
    $('baseUrl').value = profile.baseUrl;
  }
  persistProviderConfig();
}
function resetUsage() {
  window.lastKeyUsageData = null;
  $('keyUsageResult').textContent = '点击「刷新用量」查看当前 Key 的余额。';
}
function updateKeyUsageProviderUI() {
  resetUsage();
  const grsai = providerId() === 'grsai';
  $('keyUsageTitle').textContent = grsai ? 'Grsai 积分余额' : 'Key 用量管理';
  $('keyUsageSubtitle').textContent = grsai
    ? '查询当前 Grsai API Key 的可用积分'
    : '查询当前 Momo API Key 的已用额度与剩余额度';
  $('momoQuotaConfig').hidden = grsai;
}
const providerModes = {
  grsai: {
    chat: '文字聊天 / 识图',
    v1beta: 'Gemini 原生 · 对话 / 文件 / 图像',
    images: '图片生成 / 修改 · Nano Banana / GPT Image',
  },
  momo: {
    chat: '文字聊天 / 识图',
    v1beta: 'Gemini 原生 · 生图 / 文件',
    v1: 'Gemini 兼容 · v1',
    images: 'OpenAI 图片接口',
  },
};
function grsaiOrigin() {
  return providerConfig.profiles.grsai.node === 'global' ? 'https://grsaiapi.com' : 'https://grsai.dakka.com.cn';
}
function applyProviderProtocolUI() {
  const grsai = providerId() === 'grsai',
    select = $('apiMode'),
    old = select.value;
  select.replaceChildren(
    ...Object.entries(providerModes[providerId()]).map(([id, label]) => new Option(label, id))
  );
  select.value = Object.hasOwn(providerModes[providerId()], old) ? old : 'chat';
  $('baseUrl').readOnly = grsai;
  $('baseUrl').parentElement.hidden = grsai;
  $('endpointHint').textContent = grsai
    ? '地址跟随上方 Grsai 节点，无需手动修改。'
    : '填写 Momo 服务地址，无需填写具体接口路径。';
  refreshModeGuidance();
}
function loadProviderProfile(id) {
  if (!providerConfig) return;
  providerConfig.active = id === 'momo' ? 'momo' : 'grsai';
  const p = providerConfig.profiles[providerConfig.active];
  $('activeProvider').value = providerConfig.active;
  $('baseUrl').value = providerId() === 'grsai' ? grsaiOrigin() : p.baseUrl;
  $('apiKey').value = p.apiKey || '';
  $('grsaiNode').value = p.node === 'global' ? 'global' : 'china';
  $('grsaiNodeField').hidden = providerConfig.active !== 'grsai';
  persistProviderConfig();
  applyProviderProtocolUI();
  updateChatContext();
  updateKeyUsageProviderUI();
}
function initProviderSettings() {
  providerConfig = readProviderConfig();
  const legacy = (() => {
    try {
      return JSON.parse(safeStoreGet(SAVE_KEY) || '{}');
    } catch (e) {
      return {};
    }
  })();
  // One-time migration: preserve the previous Momo endpoint and any previously remembered Momo key locally.
  if (!safeStoreGet(PROVIDER_STORE_KEY)) {
    if (typeof legacy.baseUrl === 'string' && legacy.baseUrl) providerConfig.profiles.momo.baseUrl = legacy.baseUrl;
    if (legacy.rememberKey && typeof legacy.apiKey === 'string')
      providerConfig.profiles.momo.apiKey = legacy.apiKey;
  }
  loadProviderProfile(providerConfig.active);
}
$('activeProvider').addEventListener('change', () => {
  saveActiveSessionConfig();
  saveProviderProfile();
  loadProviderProfile($('activeProvider').value);
  applySessionConfig(sessions.find((x) => x.id === activeSessionId));
  renderSessionList();
  const name = providerConfig.active === 'grsai' ? 'Grsai' : 'Momo API';
  status('已切换到 ' + name + '。视频创作使用 Grsai。');
  activateModeModels($('apiMode').value, { autoFetch: !!$('apiKey').value.trim(), quiet: true });
});
$('grsaiNode').addEventListener('change', () => {
  saveProviderProfile();
  resetUsage();
  syncVideoUI();
  activateModeModels($('apiMode').value, { quiet: true });
  status('Grsai 节点已切换：' + $('baseUrl').value);
});
$('baseUrl').addEventListener('change', () => {
  saveProviderProfile();
  resetUsage();
  activateModeModels($('apiMode').value, { autoFetch: false, quiet: true });
});
$('apiKey').addEventListener('change', saveProviderProfile);

$('apiKey').addEventListener('input', () => {
  resetUsage();
  if (providerConfig) saveProviderProfile();
  window.syncStudio?.();
});
function safeStoreGet(key) {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}
function safeStoreSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}
function saveSettings() {
  const previous = (() => {
    try {
      return JSON.parse(safeStoreGet(SAVE_KEY) || '{}');
    } catch (e) {
      return {};
    }
  })();
  const cfg = {};
  CONFIG_FIELDS.forEach((id) => {
    const el = $(id);
    if (el) cfg[id] = el.value;
  });
  // 保留按协议分别记住的模型选择，避免切换模式后覆盖其他模式的模型偏好。
  cfg.modelsByMode = previous.modelsByMode || {};
  cfg.modelListsByMode = previous.modelListsByMode || {};
  // v18.0：API Key 仅保存在独立的本机服务商配置中，不进入通用设置或导出。
  cfg.rememberKey = false;
  cfg.apiKey = '';
  const ok = safeStoreSet(SAVE_KEY, JSON.stringify(cfg));
  if (!ok) $('saveNote').textContent = '当前浏览器限制了本地存储，设置可能无法跨次打开保留。';
}
function restoreSettings() {
  try {
    const raw = safeStoreGet(SAVE_KEY);
    if (!raw) return;
    const cfg = JSON.parse(raw);
    CONFIG_FIELDS.forEach((id) => {
      const el = $(id);
      if (el && typeof cfg[id] === 'string') el.value = cfg[id];
    });
    // 旧版 API Key 由 initProviderSettings() 单独迁移到 Momo 本机配置。
  } catch (e) {}
}
const SESSION_KEY = 'momo_ai_studio_sessions_v15';
const LEGACY_SESSION_KEY = 'momo_ai_studio_sessions_v14';
const FAVORITES_KEY = 'momo_ai_studio_favorites_v1';
let sessions = [],
  activeSessionId = '',
  favorites = [];
let archivedView = false,
  favoritesView = false,
  sessionSearchText = '';
const sessionDomCache = new Map();
function normalizeSessionConfig(raw, fallback = null) {
  const source = raw && typeof raw === 'object' ? raw : fallback && typeof fallback === 'object' ? fallback : {};
  const config = {};
  SESSION_CONFIG_FIELDS.forEach((id) => {
    const value = source[id];
    config[id] =
      typeof value === 'string' ? value : typeof fallback?.[id] === 'string' ? fallback[id] : $(id)?.value || '';
  });
  const choices = {},
    input =
      source.modelChoices && typeof source.modelChoices === 'object'
        ? source.modelChoices
        : fallback?.modelChoices || {};
  // v18.5 saved unscoped choices. Adopt them only once for the active provider.
  config.providerModes = {};
  for (const [provider, modes] of Object.entries(providerModes)) {
    const legacyOwner = config.apiMode === 'v1' ? 'momo' : providerId();
    const mode =
      source.providerModes?.[provider] ||
      (!source.providerModes && provider === legacyOwner ? config.apiMode : 'chat');
    config.providerModes[provider] = Object.hasOwn(modes, mode) ? mode : 'chat';
    for (const key of Object.keys(modes)) {
      const scoped = provider + '::' + key;
      const item =
        input[scoped] ||
        (!source.providerModes && provider === (key === 'v1' ? 'momo' : legacyOwner) ? input[key] : null);
      if (typeof item?.id === 'string' && item.id.trim())
        choices[scoped] = { id: item.id.trim(), manual: item.manual === true };
    }
  }
  config.modelChoices = choices;
  return config;
}
function createSessionConfigSnapshot() {
  const config = {};
  SESSION_CONFIG_FIELDS.forEach((id) => {
    const el = $(id);
    config[id] = el ? el.value : '';
  });
  const choices = {};
  config.providerModes = { [providerId()]: config.apiMode };
  const mode = $('apiMode')?.value || 'chat',
    manual = $('manualModel')?.value.trim() || '',
    selected = $('modelSelect')?.value.trim() || '',
    id = manual || selected;
  if (id) choices[modelListCacheKey(mode)] = { id, manual: !!manual };
  config.modelChoices = choices;
  return config;
}
function saveActiveSessionConfig({ captureModel = true, mode = $('apiMode').value, persist = true } = {}) {
  const session = sessions.find((x) => x.id === activeSessionId);
  if (!session) return;
  const config = normalizeSessionConfig(session.config, createSessionConfigSnapshot());
  SESSION_CONFIG_FIELDS.forEach((id) => {
    const el = $(id);
    if (el) config[id] = el.value;
  });
  config.providerModes[providerId()] = mode;
  if (captureModel) {
    const manual = $('manualModel').value.trim(),
      selected = $('modelSelect').value.trim(),
      id = manual || selected;
    if (id) config.modelChoices[modelListCacheKey(mode)] = { id, manual: !!manual };
    else delete config.modelChoices[modelListCacheKey(mode)];
  }
  session.config = config;
  if (persist) persistSessions();
}
function applySessionConfig(session) {
  if (!session) return;
  session.config = normalizeSessionConfig(session.config, createSessionConfigSnapshot());
  const config = session.config,
    mode = config.providerModes[providerId()] || 'chat';
  config.apiMode = mode;
  SESSION_CONFIG_FIELDS.forEach((id) => {
    const el = $(id);
    if (
      el &&
      (id === 'aspectRatio' || id === 'imageSize') &&
      !Array.from(el.options).some((o) => o.value === config[id])
    )
      el.add(new Option(config[id], config[id]));
    if (el) el.value = config[id];
  });
  const saved = savedModel(mode, session);
  $('manualModel').value = saved?.manual && saved.id ? saved.id : '';
  $('modelSelect').replaceChildren(new Option('正在恢复此会话的模型…', ''));
  if (saved?.id && !saved.manual) $('modelSelect').replaceChildren(new Option(saved.id, saved.id));
  refreshModeGuidance();
  updateChatContext();
  return mode;
}
function makeSession(title = '新会话') {
  return {
    id: 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
    title,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
    config: createSessionConfigSnapshot(),
  };
}
function makeMessageId() {
  return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}
function extractMessages() {
  const out = [];
  document.querySelectorAll('#messages .msg').forEach((el) => {
    const role = el.classList.contains('user') ? 'user' : 'assistant';
    const body =
      el.querySelector('.msg-body') ||
      Array.from(el.children).find((x) => x.classList.contains('msg-body')) ||
      el.querySelector('div:last-child');
    if (body) {
      if (!el.dataset.messageId) el.dataset.messageId = makeMessageId();
      out.push({
        id: el.dataset.messageId,
        createdAt: Number(el.dataset.createdAt) || Date.now(),
        role,
        content: body.dataset.rawContent ?? body._rawContent ?? body.textContent ?? '',
      });
    }
  });
  return out;
}
function persistSessions() {
  try {
    if (
      !safeStoreSet(
        SESSION_KEY,
        JSON.stringify({
          version: 3,
          activeSessionId,
          sessions: sessions.map((x) => ({
            id: x.id,
            title: x.title,
            createdAt: x.createdAt,
            updatedAt: x.updatedAt,
            archivedAt: x.archivedAt || null,
            config: normalizeSessionConfig(x.config),
            messages: (x.messages || []).map((m) => ({
              id: m.id || makeMessageId(),
              createdAt: m.createdAt || Date.now(),
              role: m.role,
              content: m.content,
            })),
          })),
        })
      )
    )
      throw Error();
    return true;
  } catch (e) {
    $('saveNote').textContent = '会话保存空间不足，请先导出重要内容或清理旧记录。';
    return false;
  }
}
function persistFavorites() {
  try {
    if (!safeStoreSet(FAVORITES_KEY, JSON.stringify({ version: 1, favorites: favorites.slice(0, 500) })))
      throw Error();
    return true;
  } catch (e) {
    $('saveNote').textContent = '收藏保存空间不足，请导出资料备份后清理部分收藏。';
    return false;
  }
}
function isFavorite(sessionId, messageId) {
  return favorites.some((x) => x.sessionId === sessionId && x.messageId === messageId);
}
function updateFavoriteButton(button, active) {
  button.textContent = active ? '★' : '☆';
  button.classList.toggle('is-favorite', active);
  button.title = active ? '取消收藏' : '收藏这条消息';
  button.setAttribute('aria-label', button.title);
}
function renderSessionList() {
  const list = $('sessionList');
  if (!list) return;
  list.replaceChildren();
  const q = (sessionSearchText || '').trim().toLocaleLowerCase();
  let visible = sessions.filter((session) => {
    if (q)
      return (
        (session.title || '').toLocaleLowerCase().includes(q) ||
        (session.messages || []).some((m) => (m.content || '').toLocaleLowerCase().includes(q))
      );
    return archivedView ? !!session.archivedAt : !session.archivedAt;
  });
  visible.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'session-drawer-foot';
    empty.textContent = q ? '没有找到匹配的会话或消息。' : archivedView ? '暂无归档会话。' : '暂无会话。';
    list.append(empty);
    return;
  }
  visible.forEach((session) => {
    const row = document.createElement('div');
    row.className =
      'session-item' + (session.id === activeSessionId ? ' active' : '') + (session.archivedAt ? ' archived' : '');
    const select = document.createElement('button');
    select.type = 'button';
    select.className = 'session-select';
    select.title = session.title || '新会话';
    const title = document.createElement('span');
    title.textContent = (session.title || '新会话') + (session.archivedAt ? ' · 已归档' : '');
    const meta = document.createElement('span');
    meta.className = 'session-meta';
    meta.textContent =
      (session.messages || []).length +
      ' 条消息 · ' +
      new Date(session.updatedAt || Date.now()).toLocaleDateString('zh-CN');
    const sessionMode = session.config?.providerModes?.[providerId()] || 'chat',
      sessionChoice = session.config?.modelChoices?.[modelListCacheKey(sessionMode)];
    const modeMeta = document.createElement('span');
    modeMeta.className = 'session-mode-meta';
    modeMeta.textContent = modeDisplayName(sessionMode) + ' · ' + (sessionChoice?.id || '未选择模型');
    select.append(title, meta, modeMeta);
    select.addEventListener('click', () => switchSession(session.id));
    row.append(select);
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'secondary session-mini';
    rename.textContent = '改名';
    rename.addEventListener('click', () => renameSession(session.id));
    const archive = document.createElement('button');
    archive.type = 'button';
    archive.className = 'secondary session-mini';
    archive.textContent = session.archivedAt ? '恢复' : '归档';
    archive.addEventListener('click', () => archiveSession(session.id));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary session-mini';
    remove.textContent = '删';
    remove.addEventListener('click', () => deleteSession(session.id));
    const menu = document.createElement('button');
    menu.className = 'more';
    menu.textContent = '•••';
    menu.setAttribute('aria-label', '管理会话');
    menu.setAttribute('aria-expanded', 'false');
    const tools = document.createElement('div');
    tools.className = 'session-actions';
    tools.hidden = true;
    tools.append(rename, archive, remove);
    menu.onclick = () => {
      tools.hidden = !tools.hidden;
      menu.setAttribute('aria-expanded', String(!tools.hidden));
    };
    remove.textContent = '删除';
    row.append(menu, tools);
    list.append(row);
    if (q) {
      const hits = (session.messages || [])
        .filter((m) => (m.content || '').toLocaleLowerCase().includes(q))
        .slice(0, 2);
      hits.forEach((m) => {
        const hit = document.createElement('button');
        hit.type = 'button';
        hit.className = 'session-hit';
        hit.textContent =
          (m.role === 'user' ? '你：' : 'AI：') + (m.content || '').replace(/\s+/g, ' ').slice(0, 130);
        hit.addEventListener('click', () => openMessage(session.id, m.id));
        list.append(hit);
      });
    }
  });
}
function saveHistory() {
  try {
    if (!activeSessionId) return;
    const session = sessions.find((x) => x.id === activeSessionId);
    if (!session) return;
    saveActiveSessionConfig({ captureModel: true, persist: false });
    const current = extractMessages();
    if (current.length !== session.messages.length || current.at(-1)?.content !== session.messages.at(-1)?.content)
      session.updatedAt = Date.now();
    session.messages = current;
    if (session.title === '新会话') {
      const first = session.messages.find((m) => m.role === 'user' && m.content.trim());
      if (first)
        session.title = first.content
          .split('（附图')[0]
          .split('（已附')[0]
          .trim()
          .replace(/^\[(图片修改|图片生成|文件提问)\]\s*/, '')
          .slice(0, 28);
    }
    sessionDomCache.set(activeSessionId, Array.from($('messages').childNodes));
    persistSessions();
    renderSessionList();
  } catch (e) {}
}
function renderSessionMessages(session) {
  const target = $('messages');
  target.replaceChildren();
  const cached = sessionDomCache.get(session.id);
  if (cached) {
    cached.forEach((node) => target.append(node));
    return;
  }
  const items = session.messages || [];
  if (!items.length) {
    const w = document.createElement('div');
    w.className = 'welcome';
    const strong = document.createElement('strong');
    strong.textContent = '新的会话';
    w.append(strong, document.createTextNode('可以开始聊天、生成或修改图片。'));
    target.append(w);
    return;
  }
  renderingHistory = true;
  try {
    items.forEach((item) => addMessage(item.role, item.content, item));
  } finally {
    renderingHistory = false;
  }
}
function showThread() {
  document.body.classList.remove('sessions-open');
  window.setWorkspace?.('chat');
  window.syncStudio?.();
}
function switchSession(id) {
  if (requestInProgress) {
    status('当前对话正在生成，请等本次请求结束后再切换会话。');
    return;
  }
  if (id === activeSessionId) {
    showThread();
    return;
  }
  stashDraft();
  saveHistory();
  const next = sessions.find((x) => x.id === id);
  if (!next) return;
  activeSessionId = id;
  loadDraft();
  state.messages = (next.messages || []).map((x) => ({ role: x.role, content: x.content }));
  applySessionConfig(next);
  renderSessionMessages(next);
  activateModeModels($('apiMode').value, { autoFetch: true, quiet: true });
  persistSessions();
  renderSessionList();
  showThread();
}
function createSession() {
  if (requestInProgress) {
    status('当前对话正在生成，完成后再新建会话。');
    return;
  }
  stashDraft();
  saveHistory();
  const session = makeSession();
  sessions.unshift(session);
  activeSessionId = session.id;
  state.messages = [];
  loadDraft();
  $('messages').replaceChildren();
  window.toggleReading?.(false);
  const w = document.createElement('div');
  w.className = 'welcome';
  const strong = document.createElement('strong');
  strong.textContent = '新的会话';
  w.append(strong, document.createTextNode('可以开始聊天、生成或修改图片。'));
  $('messages').append(w);
  persistSessions();
  renderSessionList();
  showThread();
}
function renameSession(id) {
  const session = sessions.find((x) => x.id === id);
  if (!session) return;
  const name = prompt('请输入新的会话名称', session.title || '新会话');
  if (name === null) return;
  const trimmed = name.trim();
  if (!trimmed) {
    alert('会话名称不能为空。');
    return;
  }
  session.title = trimmed.slice(0, 50);
  session.updatedAt = Date.now();
  persistSessions();
  renderSessionList();
}
function deleteSession(id) {
  if (requestInProgress) {
    status('当前对话正在生成，暂不能删除会话。');
    return;
  }
  const session = sessions.find((x) => x.id === id);
  if (!session) return;
  if (!confirm('确定删除会话「' + (session.title || '新会话') + '」吗？此操作不可撤销。')) return;
  sessions = sessions.filter((x) => x.id !== id);
  favorites = favorites.filter((x) => x.sessionId !== id);
  sessionDomCache.delete(id);
  drafts.delete(id);
  if (!sessions.length) sessions = [makeSession()];
  if (activeSessionId === id) {
    const next = sessions.find((x) => !x.archivedAt) || sessions[0];
    activeSessionId = next.id;
    loadDraft();
    state.messages = (next.messages || []).map((x) => ({ role: x.role, content: x.content }));
    applySessionConfig(next);
    renderSessionMessages(next);
    activateModeModels($('apiMode').value, { autoFetch: true, quiet: true });
  }
  persistSessions();
  persistFavorites();
  renderFavoriteList();
  renderSessionList();
}
function archiveSession(id) {
  if (requestInProgress) {
    status('当前对话正在生成，暂不能归档或恢复会话。');
    return;
  }
  saveHistory();
  const session = sessions.find((x) => x.id === id);
  if (!session) return;
  if (session.archivedAt) {
    delete session.archivedAt;
  } else {
    session.archivedAt = Date.now();
  }
  if (activeSessionId === id && session.archivedAt) {
    stashDraft();
    let next = sessions.find((x) => x.id !== id && !x.archivedAt);
    if (!next) {
      next = makeSession();
      sessions.unshift(next);
    }
    activeSessionId = next.id;
    loadDraft();
    state.messages = (next.messages || []).map((x) => ({ role: x.role, content: x.content }));
    applySessionConfig(next);
    renderSessionMessages(next);
    activateModeModels($('apiMode').value, { autoFetch: true, quiet: true });
  }
  persistSessions();
  renderSessionList();
}
function renderFavoriteList() {
  const box = $('favoriteList');
  if (!box) return;
  box.replaceChildren();
  if (!favorites.length) {
    const empty = document.createElement('div');
    empty.className = 'session-drawer-foot';
    empty.textContent = '还没有收藏内容。点击对话消息旁边的 ☆ 即可收藏。';
    box.append(empty);
    return;
  }
  favorites
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .forEach((fav) => {
      const item = document.createElement('div');
      item.className = 'favorite-item';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'favorite-open';
      open.textContent = (fav.sessionTitle || '会话') + ' · ' + (fav.role === 'user' ? '你的消息' : 'AI 回复');
      open.addEventListener('click', () => openMessage(fav.sessionId, fav.messageId));
      const excerpt = document.createElement('div');
      excerpt.className = 'favorite-excerpt';
      excerpt.textContent = (fav.content || '').slice(0, 420);
      const actions = document.createElement('div');
      actions.className = 'favorite-actions';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary';
      remove.textContent = '取消收藏';
      remove.addEventListener('click', () => {
        favorites = favorites.filter((x) => x.id !== fav.id);
        persistFavorites();
        renderFavoriteList();
        const sync = (root) =>
          Array.from(root.querySelectorAll('.msg-favorite'))
            .filter((x) => x.dataset.messageId === fav.messageId)
            .forEach((x) => updateFavoriteButton(x, false));
        sync($('messages'));
        sessionDomCache.forEach((nodes) =>
          nodes.forEach((node) => {
            if (node.nodeType === 1) {
              if (node.matches('.msg')) {
                const b = node.querySelector('.msg-favorite');
                if (b && b.dataset.messageId === fav.messageId) updateFavoriteButton(b, false);
              } else sync(node);
            }
          })
        );
      });
      actions.append(remove);
      item.append(open, excerpt, actions);
      box.append(item);
    });
}
function openMessage(sessionId, messageId) {
  const session = sessions.find((x) => x.id === sessionId);
  if (!session) {
    alert('原会话已不存在。');
    return;
  }
  if (activeSessionId !== sessionId) switchSession(sessionId);
  else showThread();
  document.body.classList.remove('sessions-open');
  setTimeout(() => {
    const el = Array.from($('messages').querySelectorAll('.msg')).find((x) => x.dataset.messageId === messageId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 120);
}
function toggleFavorite(messageEl, button) {
  saveHistory();
  const session = sessions.find((x) => x.id === activeSessionId);
  if (!session) return;
  const messageId = messageEl.dataset.messageId;
  const existing = favorites.find((x) => x.sessionId === session.id && x.messageId === messageId);
  if (existing) {
    favorites = favorites.filter((x) => x !== existing);
    updateFavoriteButton(button, false);
  } else {
    const body = messageEl.querySelector('.msg-body');
    if (!body) return;
    favorites.unshift({
      id: 'f_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      sessionId: session.id,
      sessionTitle: session.title || '新会话',
      messageId,
      role: messageEl.classList.contains('user') ? 'user' : 'assistant',
      content: body.dataset.rawContent ?? body._rawContent ?? body.textContent ?? '',
      createdAt: Date.now(),
    });
    favorites = favorites.slice(0, 500);
    updateFavoriteButton(button, true);
  }
  persistFavorites();
  renderFavoriteList();
}
function initSessions() {
  try {
    const raw = safeStoreGet(SESSION_KEY) || safeStoreGet(LEGACY_SESSION_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data.sessions))
        sessions = data.sessions
          .filter((x) => x && typeof x.id === 'string')
          .map((x) => ({
            ...x,
            config: normalizeSessionConfig(x.config, createSessionConfigSnapshot()),
            messages: Array.isArray(x.messages)
              ? x.messages
                  .filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
                  .map((m) => ({ ...m, id: m.id || makeMessageId(), createdAt: Number(m.createdAt) || Date.now() }))
              : [],
          }));
      activeSessionId = data.activeSessionId || '';
    }
    if (!sessions.length) {
      let legacy = [];
      try {
        const old = JSON.parse(safeStoreGet(CHAT_KEY) || '[]');
        if (Array.isArray(old))
          legacy = old
            .filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
            .map((m) => ({ ...m, id: m.id || makeMessageId(), createdAt: Date.now() }));
      } catch (e) {}
      const first = makeSession(legacy.find((m) => m.role === 'user')?.content?.slice(0, 28) || '新会话');
      first.messages = legacy;
      sessions = [first];
      activeSessionId = first.id;
    }
    if (!sessions.some((x) => x.id === activeSessionId))
      activeSessionId = sessions.find((x) => !x.archivedAt)?.id || sessions[0]?.id || '';
    if (!activeSessionId) {
      const first = makeSession();
      sessions = [first];
      activeSessionId = first.id;
    }
    try {
      const fav = JSON.parse(safeStoreGet(FAVORITES_KEY) || '{}');
      if (Array.isArray(fav.favorites))
        favorites = fav.favorites
          .filter(
            (x) =>
              x &&
              typeof x.id === 'string' &&
              typeof x.sessionId === 'string' &&
              typeof x.messageId === 'string' &&
              typeof x.content === 'string'
          )
          .slice(0, 500);
    } catch (e) {}
    const current = sessions.find((x) => x.id === activeSessionId);
    applySessionConfig(current);
    state.messages = (current.messages || []).map((x) => ({ role: x.role, content: x.content }));
    renderSessionMessages(current);
    persistSessions();
    persistFavorites();
    renderSessionList();
    renderFavoriteList();
  } catch (e) {
    console.warn('会话初始化失败', e);
  }
}
$('sessionOpenBtn').addEventListener('click', () => document.body.classList.add('sessions-open'));
$('sessionCloseBtn').addEventListener('click', () => document.body.classList.remove('sessions-open'));
$('sessionBackdrop').addEventListener('click', () => document.body.classList.remove('sessions-open'));
$('newSessionBtn').addEventListener('click', createSession);

$('messages').addEventListener('click', (e) => {
  const blockButton = e.target.closest('button[data-action="copy-block"]');
  if (blockButton) {
    const source = blockButton.closest('.md-block').querySelector('code');
    copyText(source.textContent, blockButton, source);
    return;
  }
  const copyButton = e.target.closest('button[data-action="copy-message"]');
  if (copyButton) {
    const message = copyButton.closest('.msg');
    if (message) copyMessageText(message, copyButton);
    return;
  }
  const favoriteButton = e.target.closest('button[data-action="favorite-message"]');
  if (!favoriteButton) return;
  const message = favoriteButton.closest('.msg');
  if (message) toggleFavorite(message, favoriteButton);
});
$('sessionSearch').addEventListener('input', (e) => {
  sessionSearchText = e.target.value || '';
  favoritesView = false;
  $('sessionList').hidden = false;
  $('favoriteList').hidden = true;
  renderSessionList();
});
$('archivedViewBtn').addEventListener('click', () => {
  archivedView = !archivedView;
  favoritesView = false;
  $('sessionList').hidden = false;
  $('favoriteList').hidden = true;
  $('archivedViewBtn').textContent = archivedView ? '返回会话' : '查看归档';
  $('favoritesViewBtn').textContent = '收藏夹';
  $('sessionSearch').value = '';
  sessionSearchText = '';
  renderSessionList();
});
$('favoritesViewBtn').addEventListener('click', () => {
  favoritesView = !favoritesView;
  $('sessionList').hidden = favoritesView;
  $('favoriteList').hidden = !favoritesView;
  $('favoritesViewBtn').textContent = favoritesView ? '返回会话' : '收藏夹';
  $('sessionSearch').value = '';
  sessionSearchText = '';
  if (favoritesView) renderFavoriteList();
  else renderSessionList();
});
// The backup schema contains no credential fields. Also remove known keys a user
// may have pasted into chat, a favorite, a title or a custom system prompt.
function backupJSON(value) {
  const keys = [
    ...new Set(
      [
        $('apiKey').value,
        $('videoApiKey').value,
        providerConfig?.profiles?.grsai?.apiKey,
        providerConfig?.profiles?.momo?.apiKey,
      ]
        .filter((k) => typeof k === 'string' && k.trim().length >= 6)
        .map((k) => k.trim())
    ),
  ];
  return JSON.stringify(
    value,
    (field, v) => {
      if (typeof v !== 'string') return v;
      for (const key of keys) v = v.replaceAll(key, '[已隐藏密钥]');
      return v;
    },
    2
  );
}
function downloadTextFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function sessionExportText(session, format) {
  const messages = session.messages || [];
  if (format === 'txt')
    return (
      '会话：' +
      (session.title || '新会话') +
      '\n导出时间：' +
      new Date().toLocaleString('zh-CN') +
      '\n\n' +
      messages
        .map((m) => (m.role === 'user' ? '你' : 'AI') + '\n' + m.content)
        .join('\n\n' + '─'.repeat(24) + '\n\n')
    );
  return (
    '# ' +
    (session.title || '新会话') +
    '\n\n导出时间：' +
    new Date().toLocaleString('zh-CN') +
    '\n\n' +
    messages.map((m) => '### ' + (m.role === 'user' ? '你' : 'AI') + '\n\n' + m.content).join('\n\n---\n\n')
  );
}
$('exportCurrentBtn').addEventListener('click', () => {
  saveHistory();
  const session = sessions.find((x) => x.id === activeSessionId);
  if (!session) return;
  const format = $('sessionExportFormat').value;
  downloadTextFile(
    'AI-Studio-' + (session.title || '当前会话').replace(/[\\/:*?"<>|]/g, '_') + '.' + format,
    sessionExportText(session, format),
    format === 'md' ? 'text/markdown' : 'text/plain'
  );
  status('当前会话已导出。图片内容不包含在文本文件中。');
});
$('exportAllBtn').addEventListener('click', () => {
  saveHistory();
  const format = $('sessionExportFormat').value;
  const ordered = sessions.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const content = ordered
    .map((session) => '[' + (session.archivedAt ? '已归档' : '正常') + ']\n\n' + sessionExportText(session, format))
    .join('\n\n' + '='.repeat(48) + '\n\n');
  downloadTextFile('AI-Studio-全部会话.' + format, content, format === 'md' ? 'text/markdown' : 'text/plain');
  status('全部会话已导出，共 ' + ordered.length + ' 个。图片内容不包含在文本文件中。');
});
$('backupDataBtn').addEventListener('click', () => {
  try {
    saveHistory();
    persistFavorites();
    const settings = {};
    CONFIG_FIELDS.forEach((id) => {
      const el = $(id);
      if (el) settings[id] = el.value;
    });
    const backup = {
      app: 'momo-ai-studio',
      backupVersion: 1,
      snippets: window.exportSnippets?.() || [],
      exportedAt: new Date().toISOString(),
      sessions: sessions.map((x) => ({
        id: x.id,
        title: x.title,
        createdAt: x.createdAt,
        updatedAt: x.updatedAt,
        archivedAt: x.archivedAt || null,
        config: normalizeSessionConfig(x.config, createSessionConfigSnapshot()),
        messages: (x.messages || []).map((m) => ({
          id: m.id || makeMessageId(),
          createdAt: m.createdAt || Date.now(),
          role: m.role,
          content: m.content,
        })),
      })),
      favorites: favorites.slice(0, 500),
      settings,
    };
    downloadTextFile(
      'AI-Studio-资料备份-' + new Date().toISOString().slice(0, 10) + '.json',
      backupJSON(backup),
      'application/json'
    );
    status(
      window.nativeStudio ? '请在系统窗口中选择备份位置。' : '资料备份已导出。文件不含 API Key，也不包含图片文件。'
    );
  } catch (e) {
    status('资料备份失败：' + e.message);
  }
});
$('restoreDataBtn').addEventListener('click', () => $('restoreDataFile').click());
$('restoreDataFile').addEventListener('change', async () => {
  const file = $('restoreDataFile').files?.[0];
  if (!file) return;
  try {
    if (file.size > 12 * 1024 * 1024) throw new Error('备份文件过大（上限 12MB）');
    const data = JSON.parse(await file.text());
    if (data.app !== 'momo-ai-studio' || data.backupVersion !== 1 || !Array.isArray(data.sessions))
      throw new Error('不是受支持的 AI Studio 资料备份文件');
    if (
      !confirm(
        '将合并会话、收藏和提示词，保留同一会话中更新较晚的版本。非敏感设置会恢复，当前 API Key 不会被读取、覆盖或导入。是否继续？'
      )
    )
      return;
    const incoming = data.sessions
      .filter((x) => x && typeof x.id === 'string')
      .map((x) => ({
        id: x.id,
        title: typeof x.title === 'string' ? x.title.slice(0, 50) : '导入会话',
        createdAt: Number(x.createdAt) || Date.now(),
        updatedAt: Number(x.updatedAt) || Date.now(),
        archivedAt: Number(x.archivedAt) || null,
        config: x.config && typeof x.config === 'object' ? normalizeSessionConfig(x.config) : null,
        messages: Array.isArray(x.messages)
          ? x.messages
              .filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
              .map((m) => ({
                id: typeof m.id === 'string' ? m.id : makeMessageId(),
                createdAt: Number(m.createdAt) || Date.now(),
                role: m.role,
                content: m.content.slice(0, 100000),
              }))
          : [],
      }));
    const map = new Map(sessions.map((x) => [x.id, x]));
    incoming.forEach((x) => {
      const old = map.get(x.id);
      if (!old || x.updatedAt > old.updatedAt) {
        map.set(x.id, x);
        sessionDomCache.delete(x.id);
      }
    });
    sessions = Array.from(map.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!sessions.some((x) => x.id === activeSessionId))
      activeSessionId = sessions.find((x) => !x.archivedAt)?.id || sessions[0]?.id || '';
    const snippetsRestored = window.mergeSnippets?.(data.snippets);
    const favs = Array.isArray(data.favorites)
      ? data.favorites
          .filter(
            (x) =>
              x &&
              typeof x.id === 'string' &&
              typeof x.sessionId === 'string' &&
              typeof x.messageId === 'string' &&
              typeof x.content === 'string'
          )
          .slice(0, 500)
      : [];
    const favMap = new Map(favorites.map((x) => [x.id, x]));
    favs.forEach((x) =>
      favMap.set(x.id, {
        id: x.id,
        sessionId: x.sessionId,
        sessionTitle: String(x.sessionTitle || '会话').slice(0, 50),
        messageId: x.messageId,
        role: x.role === 'user' ? 'user' : 'assistant',
        content: x.content.slice(0, 100000),
        createdAt: Number(x.createdAt) || Date.now(),
      })
    );
    favorites = Array.from(favMap.values())
      .filter((x) => sessions.some((s) => s.id === x.sessionId))
      .slice(0, 500);
    if (data.settings && typeof data.settings === 'object') {
      CONFIG_FIELDS.forEach((id) => {
        const el = $(id);
        if (el && typeof data.settings[id] === 'string') el.value = data.settings[id];
      });
      saveSettings();
    }
    sessions.forEach((x) => {
      if (!x.config) x.config = createSessionConfigSnapshot();
    });
    const current = sessions.find((x) => x.id === activeSessionId);
    if (current) {
      applySessionConfig(current);
      state.messages = (current.messages || []).map((x) => ({ role: x.role, content: x.content }));
      renderSessionMessages(current);
      activateModeModels($('apiMode').value, { autoFetch: true, quiet: true });
    }
    const sessionsSaved = persistSessions();
    const favoritesSaved = persistFavorites();
    renderSessionList();
    renderFavoriteList();
    syncStudio();
    status(
      !sessionsSaved || !favoritesSaved
        ? '本机空间不足，部分记录仅在本次打开时可用。请保留原备份。'
        : snippetsRestored === false
          ? '会话已合并，部分提示词超出本机容量。当前 Key 保持原样。'
          : '资料合并成功。当前 Key 保持原样，需要时请在「连接」里填写。'
    );
  } catch (e) {
    status('资料恢复失败：' + e.message);
  } finally {
    $('restoreDataFile').value = '';
  }
});

function restoreHistory() {
  initSessions();
}
restoreSettings();
initProviderSettings();

restoreHistory();
CONFIG_FIELDS.forEach((id) => {
  const el = $(id);
  if (el) el.addEventListener('change', saveSettings);
  if (el && ['baseUrl', 'manualModel', 'temperature', 'maxTokens', 'systemPrompt'].includes(id))
    el.addEventListener('input', saveSettings);
});
SESSION_CONFIG_FIELDS.filter((id) => id !== 'apiMode').forEach((id) => {
  const el = $(id);
  if (el) {
    el.addEventListener('change', () => saveActiveSessionConfig());
    if (['temperature', 'maxTokens', 'systemPrompt'].includes(id))
      el.addEventListener('input', () => saveActiveSessionConfig());
  }
});
$('modelSelect').addEventListener('change', () => {
  if ($('modelSelect').value) $('manualModel').value = '';
  saveSettings();
  rememberModelForMode();
  updateChatContext();
  refreshModeGuidance();
});
$('manualModel').addEventListener('input', () => {
  rememberModelForMode();
  updateChatContext();
  refreshModeGuidance();
});

function cleanBase() {
  if (providerId() === 'grsai') return grsaiOrigin();
  let v = $('baseUrl').value.trim().replace(/\/+$/, '');
  if (!v) throw new Error('请填写 API Base URL');
  v = v.replace(/\/(chat\/completions|images\/generations|models)$/i, '');
  return v;
}
function base() {
  const v = cleanBase();
  return /\/v1$/i.test(v) ? v : v + '/v1';
}
function originBase() {
  // Gemini 原生路由在根地址下的 /v1beta 或 /v1 命名空间，
  // 若输入框以 /v1 结尾，先去掉，避免错误拼成 /v1/v1beta。
  return cleanBase().replace(/\/v1$/i, '');
}
function geminiEndpoint(model) {
  const mode = $('apiMode').value;
  const cleanModel = model.trim().replace(/^models\//, '');
  if (mode === 'images') return base() + '/images/generations';
  return originBase() + '/' + mode + '/models/' + encodeURIComponent(cleanModel) + ':generateContent';
}
function headers() {
  const key = $('apiKey').value.trim();
  if (!key) throw new Error('请先填写 API Key');
  return { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' };
}
function status(t) {
  $('status').textContent = t;
  if (
    !$('settingsDetails').open &&
    /^(当前对话正在|备份|资料|当前会话已|全部会话|最多|读取|单个文件|附件总|暂不支持|文本文件|已切换至|图片链接|这张图片|已把上一张|已使用上一张|自动获取模型失败)/.test(
      t
    )
  )
    notify(t);
}
function sendWarning(t) {
  status(t);
  $('sendWarning').textContent = t;
  $('sendWarning').hidden = false;
  $('sendWarning').scrollIntoView({ block: 'nearest', behavior: 'instant' });
}
for (const id of [
  'apiMode',
  'manualModel',
  'modelSelect',
  'apiKey',
  'activeProvider',
  'grsaiNode',
  'imageFiles',
  'documentFiles',
]) {
  $(id).addEventListener('change', () => ($('sendWarning').hidden = true));
}
function explainApiError(message) {
  const raw = String(message || '未知错误'),
    lower = raw.toLowerCase();
  if (
    lower.includes('prompt or image unsafe') ||
    lower.includes('image unsafe') ||
    lower.includes('prompt unsafe') ||
    lower.includes('safety policy')
  )
    return (
      '模型安全审核未通过：提示词或上传图片可能触发了模型的安全限制。\n建议：简化提示词，删除容易被误解的敏感描述；将要求聚焦于光线、色彩、背景或画面风格；也可以换一张图片再试。\n原始错误：' +
      raw
    );
  if (
    lower.includes('invalid api key') ||
    lower.includes('incorrect api key') ||
    lower.includes('invalid token') ||
    lower.includes('token not found') ||
    lower.includes('no authorization header')
  )
    return (
      'API Key 无效或未被服务商识别。请检查 Key 是否完整、是否已失效，以及 API 地址是否正确。\n原始错误：' + raw
    );
  if (
    lower.includes('insufficient_quota') ||
    lower.includes('quota exceeded') ||
    lower.includes('quota is not enough') ||
    lower.includes('insufficient balance')
  )
    return (
      '额度不足：当前 Key 的剩余额度可能不够。请在「Key 用量管理」中查询余额，或联系服务商充值/调整额度。\n原始错误：' +
      raw
    );
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests'))
    return '请求过于频繁，服务商触发了速率限制。请稍后重试，或检查 Key 的并发与调用频率限制。\n原始错误：' + raw;
  if (lower.includes('503') || lower.includes('no available channel') || lower.includes('no available upstream'))
    return (
      '服务商当前没有可用的模型渠道，或上游暂时不可用。这通常不是网页故障，请换一个可用模型或稍后重试。\n原始错误：' +
      raw
    );
  if (lower.includes('cors') || lower.includes('failed to fetch') || lower.includes('网络请求失败'))
    return (
      '网络请求失败：可能是网络连接、跨域 CORS 或 API 地址问题。请确认网络正常，并检查服务商是否允许网页跨域调用。\n原始错误：' +
      raw
    );
  if (lower.includes('401')) return '鉴权失败：请检查 API Key 是否正确或已过期。\n原始错误：' + raw;
  if (lower.includes('403')) return '权限不足：当前 API Key 可能没有调用该模型或接口的权限。\n原始错误：' + raw;
  return raw;
}
async function copyMessageText(messageEl, button) {
  const body = messageEl.querySelector('.msg-body');
  const content = body?.dataset.rawContent ?? body?._rawContent ?? body?.textContent ?? '';
  return copyText(content, button, body);
}
async function copyText(content, button, source) {
  if (!content.trim()) {
    button.textContent = '暂无文字';
    return;
  }
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(content);
      copied = true;
    }
  } catch (e) {}
  if (!copied) {
    const area = document.createElement('textarea');
    area.value = content;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.append(area);
    area.focus();
    area.select();
    try {
      copied = document.execCommand('copy');
    } catch (e) {
      copied = false;
    }
    area.remove();
  }
  if (!copied && source) {
    const range = document.createRange();
    range.selectNodeContents(source);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  if (button._copyTimer) clearTimeout(button._copyTimer);
  button.textContent = copied ? '已复制' : '已选中，请手动复制';
  button.classList.toggle('copied', copied);
  button._copyTimer = setTimeout(() => {
    button.textContent = button.dataset.defaultText || '复制全文';
    button.classList.remove('copied');
  }, 1800);
}
function addMessage(role, content = '', meta = {}) {
  const w = document.querySelector('.welcome');
  if (w) w.remove();
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  el.dataset.messageId = meta.id || makeMessageId();
  el.dataset.createdAt = String(Number(meta.createdAt) || Date.now());
  const label = document.createElement('div');
  label.className = 'role';
  label.append(document.createTextNode(role === 'user' ? '你' : 'AI'));
  const favoriteBtn = document.createElement('button');
  favoriteBtn.type = 'button';
  favoriteBtn.className = 'msg-favorite';
  favoriteBtn.dataset.action = 'favorite-message';
  favoriteBtn.dataset.messageId = el.dataset.messageId;
  updateFavoriteButton(favoriteBtn, isFavorite(activeSessionId, el.dataset.messageId));
  const tools = document.createElement('div');
  tools.className = 'msg-tools';
  tools.append(favoriteBtn);
  label.append(tools);
  const body = document.createElement('div');
  body.className = 'msg-body';
  if (role === 'assistant') renderAssistantMarkdown(body, content);
  else {
    body.textContent = content;
    body._rawContent = content;
    body.dataset.rawContent = content;
  }
  el.append(label, body);
  if (role === 'assistant') {
    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'msg-copy';
    copyBtn.textContent = '复制这条回复';
    copyBtn.dataset.action = 'copy-message';
    copyBtn.dataset.defaultText = '复制这条回复';
    const toVideo = document.createElement('button');
    toVideo.type = 'button';
    toVideo.className = 'msg-copy video-text';
    toVideo.textContent = '用于视频';
    toVideo.dataset.action = 'to-video';
    actions.append(copyBtn, tableButton('导出文件', 'export-files'), toVideo);
    el.append(actions);
  }
  $('messages').append(el);
  if (renderingHistory) return body;
  saveHistory();
  if (requestInProgress && (role === 'user' || !content)) return body;
  el.scrollIntoView({
    behavior: requestInProgress || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'end',
  });
  return body;
}
async function errorMessage(res) {
  if (res.status === 413) return '渠道拒收了过大的请求（413），请缩小附件或分批发送。';
  if (res.status === 415) return '该渠道不接受这种文件格式（415），请另存为新版 Office 或纯文本。';
  let raw = '';
  try {
    raw = await res.text();
  } catch {}
  try {
    const j = JSON.parse(raw);
    if (/context_length_exceeded|maximum context length|too many input tokens/i.test(raw))
      return '内容超过模型上下文长度，请选择部分文件内容或减少携带的历史轮数。';
    return `HTTP ${res.status}：${j?.error?.message || j?.message || raw.slice(0, 600) || res.statusText}`;
  } catch {}
  return `HTTP ${res.status} ${res.statusText}${raw ? '：' + raw.slice(0, 600) : ''}`;
}
async function apiFetch(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (e) {
    if (e.name === 'TypeError')
      throw new Error(
        '网络请求失败。可能是跨域 CORS、网络连接或 API 地址问题。请确认 API 地址正确，并且服务商允许浏览器跨域访问。'
      );
    throw e;
  }
  if (!res.ok) throw new Error(await errorMessage(res));
  return res;
}
function selectedModel() {
  const manual = $('manualModel').value.trim();
  return manual || $('modelSelect').value.trim();
}
function modeDisplayName(mode = $('apiMode').value) {
  return (
    (providerId() === 'grsai' ? 'Grsai' : 'Momo') +
    ' · ' +
    { chat: '聊天 / 识图', v1beta: 'Gemini 原生', v1: 'Gemini 兼容', images: '图片生成 / 修改' }[mode]
  );
}
function isGrsaiImage(id) {
  return /nano[-_]?banana|gpt[-_]?image/i.test(id);
}
function nativeImageModel(id) {
  return /image|banana|imagen/i.test(id);
}
function isGeminiChat() {
  const mode = $('apiMode').value;
  return (
    (mode === 'v1beta' || mode === 'v1') &&
    !nativeImageModel(selectedModel()) &&
    (providerId() === 'grsai' || /gemini/i.test(selectedModel()))
  );
}
function imageMode() {
  return $('apiMode').value !== 'chat' && !isGeminiChat();
}
function updateChatContext() {
  const mode = $('apiMode')?.value || 'chat',
    model = selectedModel() || '选择模型';
  const modeEl = $('contextMode'),
    modelEl = $('contextModel'),
    stateEl = $('contextState');
  if (modeEl) modeEl.textContent = modeDisplayName(mode);
  if (modelEl) modelEl.textContent = model;
  window.syncStudio?.();
  if (stateEl) {
    stateEl.textContent = requestInProgress ? '正在请求…' : '就绪';
    stateEl.classList.toggle('busy', requestInProgress);
  }
}
function refreshModeGuidance() {
  updatePhotoPrompt();
  const mode = $('apiMode')?.value || 'chat',
    button = $('attachBtn'),
    hint = $('attachHint');
  if (!button || !hint) return;
  const grsai = providerId() === 'grsai',
    image = mode === 'images',
    gpt = /gpt[-_]?image/i.test(selectedModel());
  const generating = imageMode();
  $('fileBtn').hidden = generating;
  $('attachBtn').title = generating ? '上传参考图' : '上传图片识别';
  $('attachBtn').setAttribute('aria-label', $('attachBtn').title);
  $('attachBtn').querySelector('span').textContent = generating ? '参考图' : '图片';
  const fixed = image && (!grsai || (gpt && !imageSpec(selectedModel()).gpt));
  $('imageBar').hidden = !generating || fixed;
  for (const id of ['imageSize', 'aspectRatio']) $(id).parentElement.hidden = fixed;
  $('modeHint').textContent = grsai
    ? {
        chat: '看图请选择支持视觉的模型。支持 Word、Excel、PPT、文本和代码提问。',
        v1beta:
          'Gemini 文字模型可分析图片、PDF 和短音视频，需渠道支持。带 image 的原生图像模型使用图像输出，须渠道支持。',
        images: gpt
          ? fixed
            ? '当前旧版图片模型输出 1024 × 1024。'
            : '按型号显示尺寸和画质。GPT Image 2.6 可选 GIF 和 SVG。'
          : 'Nano Banana 3 可拆层或生成透明图。列表中的官方目录需当前 Key 支持。',
      }[mode]
    : 'Gemini 文字模型可看图和读取文件，图片模型可生图、修改原图。';
  hint.textContent = generating
    ? fixed
      ? '输出 1024 × 1024 · 请手动保存图片'
      : '最多 4 张参考图 · 请手动保存图片'
    : isGeminiChat()
      ? '支持 Office、图片、PDF、音视频与文本'
      : '支持 Word、Excel、PPT、文本和识图';
  syncCreator();
  if (!photoPrompt() && !state.pendingFiles.length)
    $('prompt').placeholder = generating ? '描述画面，或上传原图并说明修改要求…' : '输入问题，或添加图片和文件…';
  window.syncStudio?.();
}
function finishChatRequest() {
  saveHistory();
  setRequestBusy(false);
  $('sendBtn').disabled = false;
  window.refreshChatQuickNav?.();
}
function setRequestBusy(value) {
  requestInProgress = !!value;
  document.body.classList.toggle('request-busy', requestInProgress);
  document.querySelector('.settings-content').inert = requestInProgress;
  for (const id of ['attachBtn', 'fileBtn', 'advancedImage', 'aspectRatio', 'imageSize', 'applySettings'])
    $(id).disabled = requestInProgress;
  $('attachPreview').inert = requestInProgress;
  window.fitPrompt?.();
  updateChatContext();
}
function providerId() {
  return providerConfig?.active || 'momo';
}
function modelListCacheKey(mode) {
  return providerId() + '::' + mode;
}
function modelListUrl(mode = $('apiMode').value) {
  if (providerId() === 'grsai') return base() + '/models';
  const isGemini = mode === 'v1beta' || mode === 'v1';
  return isGemini ? originBase() + '/v1beta/models' : base() + '/models';
}
function readSavedSettings() {
  try {
    return JSON.parse(safeStoreGet(SAVE_KEY) || '{}');
  } catch (e) {
    return {};
  }
}
function rememberModelForMode(mode = $('apiMode').value) {
  const cfg = readSavedSettings();
  cfg.modelsByMode = cfg.modelsByMode || {};
  const manual = $('manualModel').value.trim();
  const id = manual || $('modelSelect').value.trim();
  if (id) cfg.modelsByMode[modelListCacheKey(mode)] = { id, manual: !!manual };
  else delete cfg.modelsByMode[modelListCacheKey(mode)];
  safeStoreSet(SAVE_KEY, JSON.stringify(cfg));
  saveActiveSessionConfig({ captureModel: true, mode, persist: true });
}
function savedModel(mode, session = sessions.find((x) => x.id === activeSessionId)) {
  const key = modelListCacheKey(mode);
  return session?.config?.modelChoices?.[key] || readSavedSettings().modelsByMode?.[key];
}
function idsForMode(mode, ids) {
  if (providerId() !== 'grsai') {
    if (mode === 'images') return ids.filter((id) => /dall[-_]?e|gpt[-_]?image|image[-_]?gen/i.test(id));
    if (mode === 'chat')
      return ids.filter((id) => !isGrsaiImage(id) && !/^wan-|^dall[-_]?e|^gemini-.*-image/i.test(id));
    return ids;
  }
  if (mode === 'images') return ids.filter(isGrsaiImage);
  if (mode === 'v1beta')
    return ids
      .filter((id) => /gemini/i.test(id))
      .sort((a, b) => Number(nativeImageModel(a)) - Number(nativeImageModel(b)));
  return ids.filter((id) => !isGrsaiImage(id) && !isVideoId(id) && !/^gemini-.*-image/i.test(id));
}
function populateModelOptions(mode, ids) {
  const sel = $('modelSelect');
  const saved = savedModel(mode);
  ids = idsForMode(mode, ids);
  // Keep a saved selection when the channel omits it instead of picking another billable model.
  if (
    saved?.id &&
    !saved.manual &&
    !ids.includes(saved.id) &&
    (providerId() === 'momo' || idsForMode(mode, [saved.id]).length)
  )
    ids = [saved.id, ...ids];
  sel.replaceChildren();
  if (!Array.isArray(ids) || !ids.length) {
    sel.add(new Option('该模式暂无可用模型列表', ''));
    addCatalogChoices(mode);
    state.modelIds = [];
    $('manualModel').value = saved?.manual && saved.id ? saved.id : '';
    updateChatContext();
    refreshModeGuidance();
    return false;
  }
  state.modelIds = ids.slice();
  sel.add(new Option('请选择模型…', ''));
  ids.forEach((id) => sel.add(new Option(id, id)));
  addCatalogChoices(mode);
  $('manualModel').value = saved?.manual && saved.id ? saved.id : '';
  if (saved?.manual && saved.id) {
    sel.value = ids.includes(saved.id) ? saved.id : '';
  } else sel.value = saved?.id && ids.includes(saved.id) ? saved.id : ids[0];
  rememberModelForMode(mode);
  updateChatContext();
  refreshModeGuidance();
  return true;
}
async function fetchModelList({ quiet = false } = {}) {
  const btn = $('modelsBtn');
  const generation = Symbol();
  btn._fetch = generation;
  try {
    btn.disabled = true;
    const mode = $('apiMode').value,
      requestSessionId = activeSessionId,
      cacheKey = modelListCacheKey(mode);
    const key = $('apiKey').value.trim();
    if (!key) throw new Error('请先填写 API Key');
    const url = modelListUrl(mode);
    if (!quiet) status('正在读取模型列表：GET ' + url);
    const res = await apiFetch(url, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
    });
    const data = await res.json();
    if (
      btn._fetch !== generation ||
      requestSessionId !== activeSessionId ||
      cacheKey !== modelListCacheKey($('apiMode').value) ||
      modelListUrl() !== url ||
      key !== $('apiKey').value.trim()
    )
      return false;
    const isGemini = providerId() === 'momo' && (mode === 'v1beta' || mode === 'v1');
    const models = Array.isArray(data.data)
      ? data.data
      : Array.isArray(data.models)
        ? data.models
        : Array.isArray(data)
          ? data
          : [];
    const ids = models
      .map((m) => (typeof m === 'string' ? m : isGemini ? m?.name || m?.id : m?.id || m?.name))
      .filter((id) => typeof id === 'string' && id.trim());
    const unique = [...new Set(ids.map((id) => id.trim()))];
    if (!unique.length) {
      // Do not discard the previous choice if the server returns an empty list.
      state.modelIds = [];
      status('接口请求成功，但没有识别到模型 ID。请检查返回格式或服务商是否开放该模型列表接口。');
      return false;
    }
    const cfg = readSavedSettings();
    cfg.modelListsByMode = cfg.modelListsByMode || {};
    for (const m of providerId() === 'grsai' ? Object.keys(providerModes.grsai) : [mode]) {
      cfg.modelListsByMode[modelListCacheKey(m)] = { url, ids: unique, fetchedAt: Date.now() };
    }
    safeStoreSet(SAVE_KEY, JSON.stringify(cfg));
    if (activeSessionId === requestSessionId && $('apiMode').value === mode) {
      populateModelOptions(mode, unique);
      saveSettings();
      status(
        state.modelIds.length
          ? '当前模式可选 ' + state.modelIds.length + ' 个模型。'
          : '列表中没有匹配的模型，可手动填写模型 ID。'
      );
    } else if (!quiet) {
      status('模型列表已缓存；当前会话或调用模式已变化，未覆盖当前选择。');
    }
    return true;
  } catch (e) {
    if (btn._fetch !== generation) return false;
    status(
      (quiet ? '自动获取模型失败' : '获取模型失败') +
        '：' +
        e.message +
        '。也可以手动填写模型 ID，或点击“获取当前模式模型列表”重试。'
    );
    return false;
  } finally {
    if (btn._fetch === generation) btn.disabled = false;
  }
}
$('modelsBtn').onclick = () => fetchModelList();
function activateModeModels(mode, { autoFetch = true, quiet = false } = {}) {
  let url;
  try {
    url = modelListUrl(mode);
  } catch (e) {
    $('modelSelect').replaceChildren(new Option('请先填写 API Base URL', ''));
    if (!quiet) status('请先填写 API Base URL。');
    return;
  }
  const cfg = readSavedSettings();
  const cached = cfg.modelListsByMode?.[modelListCacheKey(mode)];
  if (cached && cached.url === url && Array.isArray(cached.ids) && cached.ids.length) {
    populateModelOptions(mode, cached.ids);
    if (!quiet)
      status(state.modelIds.length ? '已恢复当前模式的模型列表。' : '没有匹配的模型，请手动填写或重新获取列表。');
    saveSettings();
    return;
  }
  state.modelIds = [];
  const choice = savedModel(mode);
  const saved =
    choice?.id && (choice.manual || providerId() === 'momo' || idsForMode(mode, [choice.id]).length)
      ? choice
      : null;
  $('modelSelect').replaceChildren(new Option('获取列表或手动填写模型 ID', ''));
  if (saved?.id && !saved.manual) $('modelSelect').replaceChildren(new Option(saved.id, saved.id));
  $('manualModel').value = saved?.manual ? saved.id : '';
  addCatalogChoices(mode);
  refreshModeGuidance();
  updateChatContext();
  if (autoFetch && $('apiKey').value.trim()) fetchModelList({ quiet });
  else if (!quiet) status('该模式暂时没有缓存模型。填写 API Key 后可自动获取，或点击“获取当前模式模型列表”。');
}
$('testBtn').onclick = async () => {
  try {
    const mode = $('apiMode').value,
      isGemini = providerId() === 'momo' && (mode === 'v1beta' || mode === 'v1');
    const url = modelListUrl(mode);
    status('正在测试模型列表接口：GET ' + url);
    const res = await apiFetch(url, {
      headers: { Authorization: 'Bearer ' + $('apiKey').value.trim(), Accept: 'application/json' },
    });
    const data = await res.json();
    const n = isGemini
      ? Array.isArray(data.models)
        ? data.models.length
        : 0
      : Array.isArray(data.data)
        ? data.data.length
        : 0;
    status(`连接成功：GET ${url} 返回 HTTP 200，识别到 ${n} 个模型条目。该结果不代表图片生成渠道一定可用。`);
  } catch (e) {
    status('测试失败：' + e.message);
  }
};

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reader.onabort = () => reject(new Error('照片读取中断，请重新选择。'));
    reader.readAsDataURL(file);
  });
}
let readingPhotos = false;
function canAskWithPhoto() {
  return (
    isGeminiChat() ||
    ($('apiMode').value === 'chat' && !(providerId() === 'grsai' && isGrsaiImage(selectedModel())))
  );
}
function photoPrompt() {
  if (!canAskWithPhoto() || !state.pendingImages.length || state.pendingFiles.length) return '';
  return state.pendingImages.length === 1 ? '请描述并分析这张图片。' : '请逐张描述并分析这些图片。';
}
function updatePhotoPrompt() {
  const defaultPrompt = photoPrompt() || (state.pendingFiles.length ? '输入问题，直接发送可总结文件…' : '');
  $('prompt').placeholder =
    defaultPrompt || (imageMode() ? '描述画面，或上传原图并说明修改要求…' : '输入问题，或添加图片和文件…');
  const label = $('attachPreview').querySelector('.photo-count');
  if (label)
    label.textContent =
      '已选 ' +
      state.pendingImages.length +
      ' / 4 张' +
      (state.pendingImages.some((item) => item.converted) ? '（已转为 JPEG 副本）' : '') +
      ' · ' +
      (defaultPrompt ? '点发送识图，也可输入问题' : '输入要求后点发送');
}
function photoFeedback(text, error = false) {
  const note = $('photoFeedback');
  note.textContent = text;
  note.hidden = !text;
  note.classList.toggle('error', error);
}
async function preparePhoto(file, remaining) {
  if (!file.size) throw new Error('文件为空，请先把照片下载到手机。');
  if (remaining <= 0) throw new Error('已达到图片总大小限制，请移除部分图片。');
  // Some phone galleries send a blank MIME type or application/octet-stream.
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const head = String.fromCharCode(...bytes);
  let mime =
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      ? 'image/jpeg'
      : bytes[0] === 137 && head.slice(1, 4) === 'PNG'
        ? 'image/png'
        : head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP'
          ? 'image/webp'
          : '';
  const original = mime && file.type !== mime ? file.slice(0, file.size, mime) : file;
  const url = URL.createObjectURL(original);
  const img = new Image();
  let blob = original;
  try {
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error('无法读取照片，请先下载原图，或转为 JPG、PNG 后重试。');
    }
    const limit = Math.min(10 * 1024 * 1024, remaining);
    if (!mime || file.size > limit) {
      // The original stays on the phone. Resize only the copy sent with this request.
      const canvas = document.createElement('canvas');
      // A large batch can have a much smaller budget per reference. Adapt the
      // working canvas before reading the next photo instead of retaining full originals.
      let scale = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
      for (let pass = 0; pass < 4; pass++) {
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('手机内存不足，请选较小的照片。');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', pass ? 0.84 : 0.9));
        canvas.width = canvas.height = 0;
        if (!blob || blob.size <= limit) break;
        scale *= Math.min(0.85, Math.sqrt(limit / blob.size) * 0.92);
      }
      if (!blob || blob.size > limit) throw new Error('处理后仍超出大小限制，请减少张数或选择较小的图片。');
      mime = blob.type;
    }
  } finally {
    URL.revokeObjectURL(url);
    img.removeAttribute('src');
  }
  const dataUrl = await fileToDataUrl(blob);
  if (!dataUrl.startsWith('data:' + mime + ';base64,')) throw new Error('文件读取不完整，请重新选择。');
  return {
    name: file.name || '照片',
    mimeType: mime,
    dataUrl,
    base64: dataUrl.split(',')[1],
    size: blob.size,
    converted: blob !== original,
  };
}
$('dismissFailedPhoto').onclick = () => {
  $('dismissFailedPhoto').hidden = true;
  photoFeedback('');
  $('sendWarning').hidden = true;
};
$('attachBtn').addEventListener('click', () => $('imageFiles').click());
$('imageFiles').addEventListener('change', async (event) => {
  const input = event.currentTarget,
    files = Array.from(input.files || []);
  if (!files.length || readingPhotos || requestInProgress) return;
  const warnings = [],
    session = activeSessionId;
  const follow = $('attachBtn').getBoundingClientRect().bottom <= window.innerHeight;
  readingPhotos = true;
  $('sendBtn').disabled = $('attachBtn').disabled = $('fileBtn').disabled = true;
  try {
    for (const [index, file] of files.entries()) {
      if (state.pendingImages.length >= 4) {
        warnings.push('一次最多 4 张，剩余照片未添加。');
        break;
      }
      photoFeedback('正在读取照片 ' + (index + 1) + ' / ' + files.length + '…');
      const total = state.pendingImages.reduce((sum, item) => sum + (item.size || 0), 0);
      try {
        const image = await preparePhoto(file, 14 * 1024 * 1024 - total);
        if (activeSessionId !== session) {
          warnings.push('会话已切换，请重新选图。');
          break;
        }
        state.pendingImages.push(image);
        renderPendingImages();
      } catch (e) {
        warnings.push((file.name || '照片') + ' · ' + e.message);
      }
    }
    if (state.pendingImages.length && $('apiMode').value === 'images' && providerId() === 'momo') {
      $('apiMode').value = 'v1beta';
      $('apiMode').dispatchEvent(new Event('change', { bubbles: true }));
    }
  } finally {
    input.value = '';
    readingPhotos = false;
    $('sendBtn').disabled = requestInProgress;
    $('attachBtn').disabled = $('fileBtn').disabled = false;
    if (session === activeSessionId) {
      photoFeedback(warnings.join(' '), warnings.length > 0);
      $('dismissFailedPhoto').hidden = !warnings.length || state.pendingImages.length > 0;
    }
    renderPendingImages();
    if (follow && session === activeSessionId)
      $('chatForm').scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
});
function clearPendingImages() {
  state.pendingImages = [];
  photoFeedback('');
  renderPendingImages();
}
const TEXT_FILE_EXTS = new Set([
  'txt',
  'md',
  'csv',
  'json',
  'xml',
  'html',
  'log',
  'yaml',
  'yml',
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'css',
  'sql',
  'sh',
  'toml',
  'ini',
]);
function formatFileSize(bytes) {
  return bytes < 1024 * 1024 ? (bytes / 1024).toFixed(0) + ' KB' : (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
function fileExt(name) {
  return (name.split('.').pop() || '').toLowerCase();
}
function renderPendingImages() {
  const box = $('attachPreview');
  attachmentAlert(fileNotices.get(activeSessionId) || '');
  box.replaceChildren();
  if (state.pendingImages.length) $('dismissFailedPhoto').hidden = true;
  if (state.pendingImages.length) {
    const label = document.createElement('div');
    label.className = 'attach-caption photo-count';
    box.append(label);
  }
  updatePhotoPrompt();
  state.pendingImages.forEach((item, index) => {
    const wrap = document.createElement('div');
    wrap.className = 'attach-thumb';
    const img = document.createElement('img');
    img.src = item.dataUrl;
    img.alt = item.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', '移除图片');
    remove.onclick = () => {
      state.pendingImages.splice(index, 1);
      photoFeedback('');
      renderPendingImages();
    };
    const name = document.createElement('span');
    name.className = 'attach-name';
    name.textContent = item.name;
    wrap.append(img, remove, name);
    box.append(wrap);
  });
  if (state.pendingFiles.length) {
    const label = document.createElement('div');
    label.className = 'attach-caption';
    label.textContent = '本次文件 · ' + state.pendingFiles.length + '/' + AttachmentLimits.count;
    const summary = document.createElement('div');
    summary.id = 'fileSummary';
    label.append(summary);
    box.append(label);
    attachmentSummary();
    state.pendingFiles.forEach((item, index) => {
      const chip = document.createElement('div');
      chip.className = 'file-chip';
      const ico = document.createElement('span');
      ico.className = 'file-chip-icon';
      const canRead = item.kind === 'text';
      ico.textContent = canRead ? (item.format?.slice(0, 5) || 'TXT').toUpperCase() : '原件';
      const name = document.createElement(canRead ? 'button' : 'span');
      name.className = 'file-chip-name';
      name.textContent = item.name;
      name.title = item.name;
      if (canRead) {
        name.type = 'button';
        name.classList.add('file-open');
        name.setAttribute('aria-label', '预览 ' + item.name);
        name.onclick = () => previewAttachment(item);
      }
      const size = document.createElement('span');
      size.className = 'file-chip-size';
      size.textContent = !canRead
        ? formatFileSize(item.size)
        : !item.text
          ? '待选段'
          : item.choice !== 'all'
            ? '已选段'
            : formatFileSize(item.size);
      size.classList.toggle('error', canRead && !item.text);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', '移除文件');
      remove.onclick = () => {
        state.pendingFiles.splice(index, 1);
        $('sendWarning').hidden = true;
        renderPendingImages();
      };
      chip.append(ico, name, size, remove);
      box.append(chip);
    });
  }
}
function clearPendingFiles() {
  attachmentAlert();
  state.pendingFiles = [];
  renderPendingImages();
}
$('fileBtn').addEventListener('click', () => $('documentFiles').click());
$('documentFiles').addEventListener('change', pickDocuments);
$('ignoreFile').onclick = () => {
  attachmentAlert();
  $('sendWarning').hidden = true;
};
$('responseAPI').addEventListener('change', refreshFileOptions);
$('directFiles').addEventListener('change', refreshFileOptions);
$('fileModeHint').onclick = () => {
  $('directFiles').checked = false;
  refreshFileOptions();
};
$('apiKey').addEventListener('input', () => {
  $('directFiles').checked = false;
  refreshFileOptions();
});
function downloadImage(src) {
  const mime = (src.match(/^data:([^;,]+)/) || [])[1] || 'image/png';
  const ext = (mime.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  const filename = 'ai-studio-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + ext;
  const trigger = (url, type) => {
    const a = document.createElement('a');
    a.href = url;
    const actual =
      {
        'image/png': 'png',
        'image/gif': 'gif',
        'image/svg+xml': 'svg',
        'image/webp': 'webp',
        'image/jpeg': 'jpg',
        'image/avif': 'avif',
      }[type?.split(';')[0]] || src.match(/\.(png|gif|svg|webp|jpg|avif)(?:[?#]|$)/i)?.[1];
    a.download = actual ? filename.replace(/\.\w+$/, '.' + actual) : filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  if (src.startsWith('data:')) {
    trigger(src);
    return;
  }
  fetch(src)
    .then((res) => {
      if (!res.ok) throw new Error('下载失败');
      return res.blob();
    })
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      trigger(url, blob.type);
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    })
    .catch(() => {
      if (window.nativeStudio) window.nativeStudio.external(src);
      else window.open(src, '_blank', 'noopener');
      status('图片链接已在新页面打开；如未自动下载，请长按图片保存。');
    });
}
function openImageLightbox(src, label) {
  const lightbox = $('imageLightbox'),
    image = $('lightboxImage');
  resetLightboxZoom();
  image.src = src;
  image.alt = label || '图片预览';
  $('lightboxDownload').onclick = () => downloadImage(src);
  lightbox.classList.add('open');
  document.body.style.overflow = 'hidden';
  $('lightboxClose').focus();
}
function closeImageLightbox() {
  $('imageLightbox').classList.remove('open');
  $('lightboxImage').src = '';
  resetLightboxZoom();
  document.body.style.overflow = '';
}
$('lightboxClose').addEventListener('click', closeImageLightbox);
$('lightboxCloseBottom').addEventListener('click', closeImageLightbox);
$('imageLightbox').addEventListener('click', (e) => {
  if (e.target === $('imageLightbox')) closeImageLightbox();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('imageLightbox').classList.contains('open')) closeImageLightbox();
});
function addImageResult(src, label = '生成的图片') {
  if (typeof src !== 'string' || !/^https?:\/\/|^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(src))
    throw Error('图片链接格式不受支持。');
  $('messages').querySelector('.welcome')?.remove();
  const box = document.createElement('div');
  box.className = 'image-result';
  const img = document.createElement('img');
  img.src = src;
  img.alt = label;
  img.style.cssText = 'display:block;width:100%;height:auto;border-radius:8px;background:#f3f5f9';
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.addEventListener('click', () => openImageLightbox(src, label));
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap';
  const caption = document.createElement('span');
  caption.textContent = label;
  caption.style.cssText = 'font-size:12px;color:var(--muted);overflow-wrap:anywhere';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'secondary';
  btn.textContent = '下载图片';
  btn.style.cssText = 'padding:8px 11px;white-space:nowrap';
  btn.addEventListener('click', () => downloadImage(src));
  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'secondary';
  editBtn.textContent = '继续修改';
  editBtn.style.cssText = 'padding:8px 11px;white-space:nowrap';
  editBtn.addEventListener('click', () => {
    if (requestInProgress) return;
    if (providerId() === 'grsai' && /^https:\/\//i.test(src)) {
      if ($('apiMode').value !== 'images') {
        $('apiMode').value = 'images';
        $('apiMode').dispatchEvent(new Event('change'));
      }
      state.pendingImages = [{ name: '上一张生成图片', dataUrl: src, remote: true, size: 0 }];
      renderPendingImages();
      $('prompt').focus();
      status('已使用上一张图片链接，请输入修改要求。若链接过期，请重新上传。');
      return;
    }
    const match = src.match(/^data:([^;,]+);base64,(.+)$/);
    if (!match) {
      status('这张图片暂时不能直接继续编辑，请先保存后重新上传。');
      return;
    }
    state.pendingImages = [
      {
        name: '上一张生成图片',
        mimeType: match[1],
        dataUrl: src,
        base64: match[2],
        size: Math.floor(match[2].length * 0.75),
      },
    ];
    renderPendingImages();
    const editMode = providerId() === 'grsai' ? 'images' : $('apiMode').value === 'v1' ? 'v1' : 'v1beta';
    if ($('apiMode').value !== editMode) {
      $('apiMode').value = editMode;
      $('apiMode').dispatchEvent(new Event('change'));
    }
    $('prompt').focus();
    status('已把上一张结果设为原图，请输入下一步修改要求。');
  });
  const motion = document.createElement('button');
  motion.textContent = '图生视频';
  motion.onclick = () => useImageForVideo(src);
  actions.append(caption, btn, editBtn, motion);
  box.append(img, actions);
  $('messages').append(box);
  sessionDomCache.set(activeSessionId, Array.from($('messages').childNodes));
  box.scrollIntoView({ behavior: 'auto', block: 'nearest' });
}
function formatElapsed(ms) {
  return (ms / 1000).toFixed(1) + ' 秒';
}
function beginProgress(title, textReply = false) {
  const card = document.createElement('div');
  card.className = 'request-progress';
  const head = document.createElement('div');
  head.className = 'progress-head';
  const heading = document.createElement('span');
  heading.textContent = title;
  const time = document.createElement('span');
  time.className = 'progress-time';
  time.textContent = '已耗时 0.0 秒';
  const rail = document.createElement('div');
  rail.className = 'progress-rail';
  const bar = document.createElement('div');
  bar.className = 'progress-bar';
  rail.append(bar);
  const detail = document.createElement('div');
  detail.className = 'progress-detail';
  detail.textContent = '准备发送请求…';
  head.append(heading, time);
  card.append(head, rail, detail);
  $('messages').append(card);
  if (!textReply) card.scrollIntoView({ behavior: 'instant', block: 'end' });
  const started = performance.now();
  const timer = setInterval(() => {
    time.textContent = '已耗时 ' + formatElapsed(performance.now() - started);
  }, 200);
  return { card, heading, time, detail, started, timer };
}
function updateProgress(tracker, message) {
  if (!tracker) return;
  tracker.detail.textContent = message;
}
function finishProgress(tracker, success, message) {
  if (!tracker) return;
  clearInterval(tracker.timer);
  tracker.card.classList.add(success ? 'done' : 'failed');
  tracker.heading.textContent = success ? '已完成' : '请求失败';
  tracker.detail.textContent = message || (success ? '已收到模型完整响应' : '请检查网络、模型和 API 设置');
  tracker.time.textContent = '本次耗时 ' + formatElapsed(performance.now() - tracker.started);
}
async function responseErrorText(res) {
  let raw = '';
  try {
    raw = await res.text();
  } catch (e) {}
  try {
    const data = JSON.parse(raw);
    return data?.error?.message || data?.message || raw.slice(0, 500) || res.statusText;
  } catch (e) {
    return raw.slice(0, 500) || res.statusText;
  }
}
async function readEvents(res, receive) {
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        if (raw === '[DONE]') return;
        receive(JSON.parse(raw));
      }
      if (done) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}
async function sendGeminiChat(prompt, model, files, tracker, answerEl, images, historyText) {
  const parts = [
    { text: prompt },
    ...images.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64 } })),
  ];
  files.forEach((file) => {
    if (file.kind === 'pdf' || file.kind === 'media')
      parts.push({ inlineData: { mimeType: file.mimeType, data: file.base64 } });
    else parts.push({ text: '\n\n【附件文件：' + file.name + '】\n' + file.text + '\n【文件结束】' });
  });
  const contents = chatContextItems().map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }],
  }));
  contents.push({ role: 'user', parts });
  const url = geminiEndpoint(model).replace(':generateContent', ':streamGenerateContent') + '?alt=sse';
  const payload = { contents };
  const system = $('systemPrompt').value.trim();
  if (system) payload.systemInstruction = { parts: [{ text: system }] };
  const generationConfig = {};
  const temp = Number($('temperature').value),
    limit = Number($('maxTokens').value);
  if ($('temperature').value && temp >= 0 && temp <= 2) generationConfig.temperature = temp;
  if (Number.isInteger(limit) && limit > 0) generationConfig.maxOutputTokens = limit;
  payload.generationConfig = generationConfig;
  updateProgress(tracker, '已提交提问，正在等待 Gemini 回复…');
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...headers(), Accept: 'text/event-stream' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + '：' + (await responseErrorText(res)));
  if (!res.body) throw new Error('浏览器未提供流式响应读取能力。');
  let answer = '';
  function receive(chunk) {
    if (chunk.error) throw new Error(chunk.error.message || JSON.stringify(chunk.error));
    const delta = (chunk.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought)
      .map((p) => p.text || '')
      .join('');
    if (!delta) return;
    answer += delta;
    streamMarkdown(answerEl, answer);
    updateProgress(tracker, 'AI 正在回复，已接收 ' + answer.length.toLocaleString() + ' 个字符…');
  }
  if ((res.headers.get('content-type') || '').includes('application/json')) {
    const data = await res.json();
    (Array.isArray(data) ? data : [data]).forEach(receive);
  } else {
    await readEvents(res, receive);
  }
  if (!answer) throw new Error('模型已结束响应，但没有返回可显示的文字内容。');
  finishMarkdown(answerEl, answer);
  state.messages.push({ role: 'user', content: historyText }, { role: 'assistant', content: answer });
  saveHistory();
  return answer;
}
function errorText(data, fallback = '接口返回错误') {
  return data?.error?.message || data?.error?.details?.[0]?.message || data?.message || data?.detail || fallback;
}
function loadQuotaManualConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem('momoQuotaRmbConfig') || '{}');
    if (saved.totalRmb) $('keyTotalRmbInput').value = saved.totalRmb;
  } catch (e) {}
}
function saveQuotaManualConfig() {
  const config = { totalRmb: Number($('keyTotalRmbInput').value) };
  try {
    localStorage.setItem('momoQuotaRmbConfig', JSON.stringify(config));
  } catch (e) {}
  return config;
}
function formatQuotaRmb(rawQuota, totalRaw, totalRmb) {
  const points = Number(rawQuota),
    base = Number(totalRaw),
    rmb = Number(totalRmb);
  if (!Number.isFinite(points) || !Number.isFinite(base) || base <= 0 || !Number.isFinite(rmb) || rmb <= 0)
    return null;
  return '¥' + ((points / base) * rmb).toFixed(2);
}
function renderKeyUsage(data) {
  const box = $('keyUsageResult');
  box.replaceChildren();
  const manual = saveQuotaManualConfig(),
    totalRaw = Number(data.total_granted),
    totalRmb = Number(manual.totalRmb);
  const canConvert = Number.isFinite(totalRaw) && totalRaw > 0 && Number.isFinite(totalRmb) && totalRmb > 0;
  const rows = [],
    item = (label, value) => rows.push({ label, value });
  item('Key 名称', data.name || '当前 Key');
  item(
    '累计已消耗',
    canConvert ? formatQuotaRmb(data.total_used, totalRaw, totalRmb) || '暂不可换算' : '暂不可换算'
  );
  item(
    '剩余额度',
    data.unlimited_quota
      ? '无限额度'
      : canConvert
        ? formatQuotaRmb(data.total_available, totalRaw, totalRmb) || '暂不可换算'
        : '暂不可换算'
  );
  item('总额度', data.unlimited_quota ? '无限额度' : canConvert ? '¥' + totalRmb.toFixed(2) : '暂不可换算');
  if (data.expires_at) item('有效期至', new Date(Number(data.expires_at) * 1000).toLocaleString('zh-CN'));
  else item('有效期', '长期有效');
  const grid = document.createElement('div');
  grid.className = 'key-usage-grid';
  rows.forEach((row) => {
    const cell = document.createElement('div');
    cell.className = 'key-usage-cell';
    const label = document.createElement('span');
    label.textContent = row.label;
    const value = document.createElement('strong');
    value.textContent = row.value;
    cell.append(label, value);
    grid.append(cell);
  });
  const note = document.createElement('div');
  note.className = 'key-usage-note';
  note.textContent = canConvert
    ? '按后台总额度 ¥' +
      totalRmb.toFixed(2) +
      ' 校准，并依据 API 返回的剩余额度/总额度比例计算。后台总额度变化时，请同步修改上方金额。'
    : '已获取 Key 额度，但无法换算。请填写后台显示的总额度，并确认 API 返回 total_granted。';
  box.append(grid, note);
}
async function queryKeyUsage() {
  const button = $('queryKeyUsageBtn'),
    key = $('apiKey').value.trim();
  const provider = providerId(),
    address = $('baseUrl').value;
  const stale = () =>
    providerId() !== provider || key !== $('apiKey').value.trim() || address !== $('baseUrl').value;
  if (!key) {
    $('keyUsageResult').textContent = '请先填写 API Key。';
    status('请先填写 API Key，再查询 Key 用量。');
    return;
  }
  button.disabled = true;
  button.textContent = '查询中…';
  $('keyUsageResult').textContent = '正在查询当前 Key 的额度…';
  try {
    const root = originBase();
    if (providerId() === 'grsai') {
      // Grsai owns a distinct credits endpoint and response schema; do not use the New API quota endpoint.
      let response;
      try {
        response = await fetch(root + '/client/openapi/getAPIKeyCredits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ apiKey: key }),
          cache: 'no-store',
        });
      } catch (networkError) {
        throw new Error(
          '无法连接 Grsai 积分接口。请检查所选节点、网络及服务商 CORS 设置。浏览器错误：' +
            (networkError.message || 'Failed to fetch')
        );
      }
      const raw = await response.text();
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch (e) {
        throw new Error(
          'Grsai 积分接口返回的不是 JSON（HTTP ' + response.status + '）。请检查节点地址或接口可用性。'
        );
      }
      if (!response.ok)
        throw new Error(payload?.msg || payload?.message || payload?.error?.message || 'HTTP ' + response.status);
      const code = payload?.code;
      if (code !== undefined && Number(code) !== 0)
        throw new Error(payload?.msg || payload?.message || payload?.error?.message || 'Grsai 接口错误码：' + code);
      const creditsRaw = payload?.data?.credits;
      const credits =
        typeof creditsRaw === 'number' ? creditsRaw : typeof creditsRaw === 'string' ? Number(creditsRaw) : NaN;
      if (!Number.isFinite(credits) || credits < 0) {
        throw new Error(payload?.msg || payload?.message || 'Grsai 返回成功，但没有识别到 data.credits 积分字段。');
      }
      if (stale()) return;
      renderGrsaiCredits(credits, payload.data);
      status('Grsai 积分查询成功：' + credits.toLocaleString('zh-CN') + ' Credits');
      return;
    }

    const auth = { Authorization: 'Bearer ' + key, Accept: 'application/json' };
    // Momo / New API keeps its own quota endpoint and RMB calibration.
    let usageRes;
    try {
      usageRes = await fetch(root + '/api/usage/token/', { method: 'GET', headers: auth, cache: 'no-store' });
    } catch (networkError) {
      throw new Error(
        '额度接口无法从当前网页访问。浏览器报告 Failed to fetch，通常是服务商 CORS/OPTIONS 预检未放行，或接口网络不可达。请服务商允许来源 https://hlhshiko-collab.github.io，并允许 GET、OPTIONS 及 Authorization、Accept 请求头。原始错误：' +
          (networkError.message || 'Failed to fetch')
      );
    }
    let usageBody;
    try {
      usageBody = await usageRes.json();
    } catch (e) {
      usageBody = { message: '服务商返回了无法识别的数据' };
    }
    if (!usageRes.ok || usageBody.code !== true || !usageBody.data) {
      const msg = usageBody?.message || usageBody?.error?.message || 'HTTP ' + usageRes.status;
      throw new Error(msg);
    }
    if (stale()) return;
    window.lastKeyUsageData = usageBody.data;
    renderKeyUsage(usageBody.data);
    status('Key 用量查询成功：' + (usageBody.data.name || '当前 Key'));
  } catch (err) {
    if (stale()) return;
    const box = $('keyUsageResult');
    box.replaceChildren();
    const error = document.createElement('div');
    error.className = 'key-usage-error';
    error.textContent = explainApiError(err.message);
    box.append(error);
    status('Key 用量查询失败：' + err.message);
  } finally {
    button.disabled = false;
    button.textContent = '刷新用量';
  }
}
function renderGrsaiCredits(credits, data = {}) {
  const box = $('keyUsageResult');
  box.replaceChildren();
  const grid = document.createElement('div');
  grid.className = 'key-usage-grid';
  const cell = document.createElement('div');
  cell.className = 'key-usage-cell';
  const label = document.createElement('span');
  label.textContent = '当前 Key 可用积分';
  const value = document.createElement('strong');
  value.textContent = credits.toLocaleString('zh-CN') + ' Credits';
  cell.append(label, value);
  grid.append(cell);
  if (data?.name) {
    const keyCell = document.createElement('div');
    keyCell.className = 'key-usage-cell';
    const keyLabel = document.createElement('span');
    keyLabel.textContent = 'Key 名称';
    const keyValue = document.createElement('strong');
    keyValue.textContent = String(data.name);
    keyCell.append(keyLabel, keyValue);
    grid.append(keyCell);
  }
  const note = document.createElement('div');
  note.className = 'key-usage-note';
  note.textContent = '显示 Grsai 返回的可用积分，实际扣费以服务商账单为准。';
  box.append(grid, note);
}

$('queryKeyUsageBtn').addEventListener('click', queryKeyUsage);
loadQuotaManualConfig();
$('keyTotalRmbInput').addEventListener('change', () => {
  saveQuotaManualConfig();
  if (window.lastKeyUsageData) renderKeyUsage(window.lastKeyUsageData);
});

async function generateGrsaiImage(prompt, model, tracker, images) {
  const baseUrl = grsaiOrigin(),
    auth = headers();
  const endpoint = baseUrl + '/v1/api/generate';
  const action = model === 'nano-banana-3' ? nanoPrompts[$('nanoAction').value] : null;
  const payload = {
    model,
    prompt: action ? [prompt, action].join('\n\n') : prompt,
    images: images.map((img) => img.dataUrl),
    replyType: 'async',
    ...grsaiImageOptions(model, images),
  };
  updateProgress(tracker, '正在提交 Grsai 图片生成任务…');
  status('正在调用 Grsai 图片接口：' + endpoint);
  return await submitImageJob(baseUrl, auth, payload, tracker);
}
async function generateImage(prompt, model, referenceImages = [], files = [], tracker = null) {
  const mode = $('apiMode').value;
  if (providerId() === 'grsai' && mode === 'images') {
    const count = await generateGrsaiImage(prompt, model.replace(/^models\//, ''), tracker, referenceImages);
    status('Grsai 图片生成成功：' + model + '，收到 ' + count + ' 张图片。');
    return;
  }
  const endpoint = geminiEndpoint(model);
  let payload;
  if (mode === 'images') {
    payload = { model, prompt, n: 1, size: '1024x1024' };
  } else {
    const imageConfig = { aspectRatio: $('aspectRatio').value };
    const imageSize = $('imageSize').value;
    if (imageSize) imageConfig.imageSize = imageSize;
    payload = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            ...(referenceImages || []).map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64 } })),
            ...(files || []).map((file) =>
              file.kind === 'pdf'
                ? { inlineData: { mimeType: 'application/pdf', data: file.base64 } }
                : { text: '\n\n【附件文件：' + file.name + '】\n' + file.text + '\n【文件结束】' }
            ),
          ],
        },
      ],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig },
    };
  }
  updateProgress(tracker, '请求已发送，模型正在生成图片…');
  status('正在调用：' + endpoint);
  let count = 0;
  if (mode === 'images') {
    const res = await fetch(endpoint, { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
    const raw = await res.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      data = { raw };
    }
    if (!res.ok)
      throw new Error(
        'HTTP ' +
          res.status +
          '：' +
          errorText(data, typeof data.raw === 'string' ? data.raw.slice(0, 700) : res.statusText)
      );
    for (const item of Array.isArray(data.data) ? data.data : []) {
      if (item.b64_json) {
        addImageResult('data:image/png;base64,' + item.b64_json);
        count++;
      } else if (item.url) {
        addImageResult(item.url);
        count++;
      }
    }
  } else {
    const streamUrl = endpoint.replace(':generateContent', ':streamGenerateContent') + '?alt=sse';
    const res = await fetch(streamUrl, {
      method: 'POST',
      headers: { ...headers(), Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + '：' + (await responseErrorText(res)));
    if (!res.body) throw new Error('浏览器未提供流式响应读取能力。');
    function receive(chunk) {
      if (chunk.error) throw Error(chunk.error.message || String(chunk.error));
      for (const part of (chunk.candidates || []).flatMap((c) => c.content?.parts || [])) {
        if (part.thought) continue;
        const inline = part.inlineData || part.inline_data;
        if (inline?.data) {
          const mime = inline.mimeType || inline.mime_type || 'image/png';
          count++;
          addImageResult('data:' + mime + ';base64,' + inline.data, '生成的图片 ' + count);
          updateProgress(tracker, '已收到 ' + count + ' 张图片。');
        }
        if (part.text?.trim()) addMessage('assistant', part.text);
      }
    }
    if ((res.headers.get('content-type') || '').includes('application/json')) {
      const data = await res.json();
      (Array.isArray(data) ? data : [data]).forEach(receive);
    } else await readEvents(res, receive);
  }
  if (!count)
    throw new Error(
      '请求结束，但没有收到图片数据。请确认所选模型支持图像输出，并检查服务商是否开放 Gemini 图像生成渠道。'
    );
  updateProgress(tracker, '已收到 ' + count + ' 张图片，正在完成结果整理…');
  status('图片生成成功：' + model + '，收到 ' + count + ' 张图片。');
}
$('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('sendWarning').hidden = true;
  if (requestInProgress) {
    sendWarning('上一条请求仍在进行，请等待完成。');
    return;
  }
  if (readingPhotos) {
    sendWarning('正在读取附件，请稍候。');
    return;
  }
  if (!$('dismissFailedPhoto').hidden && !state.pendingImages.length) {
    sendWarning('照片未添加成功，请重选或移除失败的照片。');
    return;
  }
  if (fileNotices.has(activeSessionId)) {
    sendWarning('有文件未成功添加，请重新选择，或点「忽略未加入的文件」。');
    return;
  }
  const text =
      $('prompt').value.trim() ||
      photoPrompt() ||
      (state.pendingFiles.length ? '请阅读所附文件，概括主要内容并指出重点。' : ''),
    model = selectedModel();
  if (!text) {
    sendWarning(state.pendingImages.length ? '请输入对图片的具体要求。' : '请先输入消息或选择照片。');
    return;
  }
  if (!$('apiKey').value.trim()) {
    window.openSettings?.('connection');
    status('请先填写当前服务商的 API Key。');
    return;
  }
  if (!model) {
    window.openSettings?.('models');
    status('请获取模型列表，或填写模型 ID。');
    return;
  }
  let h, endpoint;
  try {
    h = headers();
  } catch (err) {
    sendWarning(err.message);
    return;
  }
  let mode = $('apiMode').value;
  const grsai = providerId() === 'grsai';
  const referenceImages = state.pendingImages.slice(),
    pendingFiles = state.pendingFiles.slice();
  if (grsai && isVideoId(model)) {
    sendWarning('请在「视频」页面选择对应模型生成视频。');
    return;
  }
  if (grsai && mode === 'chat' && isGrsaiImage(model)) {
    mode = 'images';
    $('apiMode').value = mode;
    rememberModelForMode(mode);
    saveSettings();
    refreshModeGuidance();
    updateChatContext();
  }
  if (grsai && mode === 'images' && !isGrsaiImage(model)) {
    sendWarning('请选择 Nano Banana 或 GPT Image 模型。');
    return;
  }
  if (grsai && mode === 'images') {
    try {
      grsaiImageOptions(model, referenceImages);
    } catch (e) {
      sendWarning(e.message);
      return;
    }
  }
  if (grsai && mode === 'v1beta' && !/gemini/i.test(model)) {
    sendWarning('Gemini 原生模式请选择 Gemini 模型。');
    return;
  }
  if (referenceImages.some((img) => img.remote) && !(grsai && mode === 'images')) {
    sendWarning('上一张结果链接仅用于 Grsai 图片修改。请移除后重新上传原图。');
    return;
  }
  if (referenceImages.length && mode === 'images' && !grsai) {
    sendWarning('请切换到 Momo Gemini 原生模式修改图片。');
    return;
  }
  const issue = attachmentProblem(pendingFiles);
  if (issue) {
    sendWarning(issue);
    return;
  }
  const fileNote = pendingFiles.length ? '（附件：' + pendingFiles.map((f) => f.name).join('、') + '）' : '';
  if (
    grsai &&
    mode === 'images' &&
    referenceImages.some((x) => !x.remote && !/^image\/(png|jpe?g|webp)$/i.test(x.mimeType))
  ) {
    sendWarning('图片修改请使用 JPG、PNG 或 WebP 文件。');
    return;
  }
  if (
    isGeminiChat() ||
    (!grsai && mode !== 'chat' && pendingFiles.length && !referenceImages.length && !nativeImageModel(model))
  ) {
    const historyText =
      text + fileNote + (referenceImages.length ? '（附图 ' + referenceImages.length + ' 张）' : '');
    setRequestBusy(true);
    addMessage('user', historyText);
    $('prompt').value = '';
    window.fitPrompt?.();
    $('sendBtn').disabled = true;
    const tracker = beginProgress('正在等待 Gemini 回复', true);
    const answerEl = addMessage('assistant', '');
    window.chatReading?.begin(tracker.card);
    try {
      await sendGeminiChat(text, model, pendingFiles, tracker, answerEl, referenceImages, historyText);
      finishProgress(tracker, true, 'Gemini 已返回完整答复。');
      clearPendingFiles();
      clearPendingImages();
      status('回答完成：' + model);
    } catch (err) {
      const error = 'Gemini 请求失败：' + explainApiError(err.message);
      interruptMarkdown(answerEl, error);
      finishProgress(tracker, false, error);
      status(error);
    } finally {
      finishChatRequest();
    }
    return;
  }
  if (mode !== 'chat') {
    setRequestBusy(true);
    addMessage(
      'user',
      (referenceImages.length ? '[图片修改] ' : '[图片生成] ') +
        text +
        (referenceImages.length ? '（已附 ' + referenceImages.length + ' 张原图）' : '')
    );
    $('prompt').value = '';
    window.fitPrompt?.();
    $('sendBtn').disabled = true;
    const tracker = beginProgress(referenceImages.length ? '正在修改图片' : '正在生成图片');
    try {
      await generateImage(text, model, referenceImages, pendingFiles, tracker);
      finishProgress(tracker, true, '图片结果已返回，可保存或继续修改。');
      clearPendingImages();
      clearPendingFiles();
    } catch (err) {
      finishProgress(tracker, false, explainApiError(err.message));
      addMessage('assistant', '图片生成失败：' + explainApiError(err.message));
      status('图片生成失败：' + explainApiError(err.message));
    } finally {
      finishChatRequest();
    }
    return;
  }
  refreshFileOptions();
  const responses = useResponses();
  const direct = responses && $('directFiles').checked;
  const filesOut = new Map(),
    submittedNode = responses ? grsaiOrigin() : '';
  $('directFiles').checked = false;
  refreshFileOptions();
  endpoint = base() + (responses ? '/responses' : '/chat/completions');
  setRequestBusy(true);
  const outgoing = [];
  const system = $('systemPrompt').value.trim();
  if (system) outgoing.push({ role: 'system', content: system });
  const inputText =
    text +
    pendingFiles
      .filter((f) => f.kind === 'text')
      .map((f) => '\n\n【附件文件：' + f.name + '】\n' + f.text + '\n【文件结束】')
      .join('');
  const historyUserText =
    text + fileNote + (referenceImages.length ? '（附图 ' + referenceImages.length + ' 张）' : '');
  const rawFiles = pendingFiles.filter((f) => f.kind === 'pdf' || f.kind === 'legacy');
  const userContent =
    referenceImages.length || rawFiles.length
      ? [
          { type: 'text', text: inputText },
          ...referenceImages.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } })),
          ...rawFiles.map((file) => ({
            type: 'input_file',
            filename: file.name,
            file_data: 'data:' + file.mimeType + ';base64,' + file.base64,
          })),
        ]
      : inputText;
  outgoing.push(...chatContextItems(), { role: 'user', content: userContent });
  addMessage('user', historyUserText);
  $('prompt').value = '';
  window.fitPrompt?.();
  $('sendBtn').disabled = true;
  const tracker = beginProgress('正在等待 AI 回复', true);
  const answerEl = addMessage('assistant', '');
  window.chatReading?.begin(tracker.card);
  let answer = '';
  try {
    const payload = responses ? asResponsesInput(outgoing, model) : { model, messages: outgoing, stream: true };
    const temp = Number($('temperature').value);
    if (direct) {
      payload.tools = [{ type: 'code_interpreter', container: { type: 'auto' } }];
      payload.tool_choice = 'required';
      payload.instructions = [
        payload.instructions,
        '使用代码解释器生成用户要求的实际文件并附上下载链接，同时在回复中提供主要内容供本地导出。',
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (!responses && Number.isFinite(temp) && temp >= 0 && temp <= 2) payload.temperature = temp;
    const max = Number($('maxTokens').value);
    if ($('maxTokens').value.trim() && Number.isInteger(max) && max > 0)
      payload[responses ? 'max_output_tokens' : 'max_tokens'] = max;
    status('正在调用模型：' + model);
    updateProgress(tracker, '请求已发送，等待模型首段回复…');
    const res = await apiFetch(endpoint, {
      method: 'POST',
      headers: { ...h, Accept: 'text/event-stream, application/json' },
      body: JSON.stringify(payload),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const appendDelta = (delta) => {
      let piece = '';
      if (typeof delta === 'string') piece = delta;
      else if (Array.isArray(delta))
        piece = delta
          .map((part) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
          .join('');
      else if (delta && typeof delta === 'object' && typeof delta.text === 'string') piece = delta.text;
      if (piece) {
        answer += piece;
        streamMarkdown(answerEl, answer);
        updateProgress(tracker, 'AI 正在回复，已接收 ' + answer.length.toLocaleString() + ' 个字符…');
        tracker.time.textContent = '已耗时 ' + formatElapsed(performance.now() - tracker.started);
      }
    };
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (data?.error) throw new Error(data.error.message || JSON.stringify(data.error));
      if (responses) collectFileRefs(filesOut, data);
      appendDelta(responses ? responseText(data) : data?.choices?.[0]?.message?.content);
    } else {
      if (!res.body) throw new Error('浏览器未提供流式响应读取能力。');
      await readEvents(res, (chunk) => {
        if (chunk.error) throw Error(chunk.error.message || String(chunk.error));
        if (responses) {
          collectFileRefs(filesOut, chunk);
          if (['response.output_text.delta', 'response.refusal.delta'].includes(chunk.type))
            appendDelta(chunk.delta);
          else if (chunk.type === 'response.completed' && !answer) appendDelta(responseText(chunk.response));
          else if (['response.failed', 'response.incomplete', 'error'].includes(chunk.type))
            throw Error(chunk.response?.error?.message || chunk.message || '回答未完成，请检查输出限制。');
        } else appendDelta(chunk?.choices?.[0]?.delta?.content);
      });
    }
    if (!answer && filesOut.size) answer = '已收到文件，请及时下载。';
    if (!answer && direct) throw Error('渠道没有返回可下载文件。可取消文件生成，正常提问后选「导出文件」。');
    if (!answer)
      throw new Error(
        '请求已发出但没有收到文本。若错误为 503 No available channel，通常需要服务商检查模型渠道/分组；网页无法自行修复服务端渠道。'
      );
    finishMarkdown(answerEl, answer);
    if (direct || filesOut.size) showReturnedFiles(answerEl, filesOut, submittedNode);
    state.messages.push({ role: 'user', content: historyUserText }, { role: 'assistant', content: answer });
    saveHistory();
    if (referenceImages.length) clearPendingImages();
    if (pendingFiles.length) clearPendingFiles();
    finishProgress(tracker, true, '已接收完整回复，共 ' + answer.length.toLocaleString() + ' 个字符。');
    status('回答完成。当前模型：' + model);
  } catch (err) {
    interruptMarkdown(
      answerEl,
      '调用失败：' +
        explainApiError(err.message) +
        (direct ? '\n本次尝试使用代码解释器，渠道可能不支持。未自动重试。可改用普通对话后导出文件。' : '')
    );
    finishProgress(tracker, false, explainApiError(err.message));
    status('调用失败：' + explainApiError(err.message));
  } finally {
    finishChatRequest();
  }
});
$('clearBtn').onclick = () => {
  if (requestInProgress) {
    status('当前对话正在生成，暂不能清空。');
    return;
  }
  if (!confirm('清空当前会话的全部对话内容？其他会话不会受影响。')) return;
  state.messages = [];
  sessionDomCache.delete(activeSessionId);
  drafts.delete(activeSessionId);
  fileNotices.delete(activeSessionId);
  $('directFiles').checked = false;
  refreshFileOptions();
  loadDraft();
  $('messages').replaceChildren();
  window.toggleReading?.(false);
  const w = document.createElement('div');
  w.className = 'welcome';
  const title = document.createElement('strong');
  title.textContent = '对话已清空';
  w.append(title, document.createTextNode('当前会话已清空，可以重新开始。'));
  $('messages').append(w);
  const session = sessions.find((x) => x.id === activeSessionId);
  if (session) {
    session.messages = [];
    session.title = '新会话';
    session.updatedAt = Date.now();
  }
  persistSessions();
  renderSessionList();
  status('当前会话已清空，其他会话保持不变。');
};

// 对 content://downloads/... 这种本地打开方式，提供独立的 JSON 备份/恢复，不依赖浏览器存储是否保留。
$('exportSettingsBtn').addEventListener('click', () => {
  try {
    const cfg = { version: 3, provider: providerId(), exportedAt: new Date().toISOString(), settings: {} };
    CONFIG_FIELDS.forEach((id) => {
      const el = $(id);
      if (el) cfg.settings[id] = el.value;
    });
    cfg.settings.rememberKey = false;
    const blob = new Blob([backupJSON(cfg)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-chat-settings-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    status(
      window.nativeStudio
        ? '请在系统窗口中选择备份位置。'
        : '设置备份已导出。文件不包含 API Key，请在新设备手动填写。'
    );
  } catch (e) {
    status('备份失败：' + e.message);
  }
});
$('importSettingsBtn').addEventListener('click', () => $('importSettingsFile').click());
$('importSettingsFile').addEventListener('change', async () => {
  const file = $('importSettingsFile').files?.[0];
  if (!file) return;
  try {
    const cfg = JSON.parse(await file.text());
    const settings = cfg?.settings || cfg;
    if (!settings || typeof settings !== 'object') throw new Error('文件格式不正确');
    const mode = settings.apiMode;
    if ((cfg.provider && cfg.provider !== providerId()) || !Object.hasOwn(providerModes[providerId()], mode))
      throw Error('请先切换到备份中使用的服务商');
    $('apiMode').value = mode;
    for (const id of SESSION_CONFIG_FIELDS) if (typeof settings[id] === 'string') $(id).value = settings[id];
    const selected = settings.modelSelect;
    $('modelSelect').replaceChildren(new Option(selected || '请选择模型', selected || ''));
    $('manualModel').value = typeof settings.manualModel === 'string' ? settings.manualModel : '';
    rememberModelForMode();
    saveSettings();
    activateModeModels(mode, { autoFetch: false, quiet: true });
    status('设置恢复成功。请点击“获取当前模式模型列表”；若备份不含 API Key，请重新填写。');
  } catch (e) {
    status('恢复失败：' + e.message);
  } finally {
    $('importSettingsFile').value = '';
  }
});

$('apiMode').addEventListener('change', () => {
  if (!$('apiMode').value) $('apiMode').value = 'chat';
  const mode = $('apiMode').value;
  saveSettings();
  saveActiveSessionConfig({ captureModel: false });
  renderPendingImages();
  refreshModeGuidance();
  updateChatContext();
  if (mode === 'chat')
    status(
      (providerId() === 'grsai' ? 'Grsai 文字 / 视觉聊天' : '文字聊天') +
        '：POST ' +
        base() +
        '/chat/completions；模型列表：GET ' +
        base() +
        '/models'
    );
  else if (mode === 'images')
    status(
      providerId() === 'grsai'
        ? 'Grsai 图片生成：POST ' + base() + '/api/generate，自动查询 /v1/api/result。'
        : 'OpenAI 图片接口：POST ' + base() + '/images/generations。New API 文档参数主要对应 DALL·E / GPT Image。'
    );
  else if (isGeminiChat()) status('Grsai Gemini 原生对话，请选择 Gemini 模型。');
  else
    status(
      'Gemini 图片生成：POST ' +
        originBase() +
        '/' +
        mode +
        '/models/{model}:generateContent；Gemini 模型列表使用 GET ' +
        originBase() +
        '/v1beta/models。'
    );
  activateModeModels(mode, { autoFetch: true, quiet: false });
});

$('prompt').addEventListener('keydown', (e) => {
  if (
    e.key === 'Enter' &&
    (!matchMedia('(pointer:coarse)').matches || e.ctrlKey || e.metaKey) &&
    !e.shiftKey &&
    !e.isComposing &&
    e.keyCode !== 229
  ) {
    e.preventDefault();
    $('chatForm').requestSubmit();
  }
});
status('更改自动保存在本机。');
activateModeModels($('apiMode').value, { autoFetch: !!$('apiKey').value.trim(), quiet: true });
refreshModeGuidance();
updateChatContext();
