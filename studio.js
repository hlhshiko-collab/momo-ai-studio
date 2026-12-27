let workspace = 'chat';
const desktop = matchMedia('(min-width: 941px)');
const nav = document.querySelector('.workspace-nav');
function layoutNav() {
  if (desktop.matches) $('newSessionBtn').after(nav);
  else $('mobileNav').append(nav);
  document.body.classList.remove('sessions-open');
}
desktop.addEventListener('change', layoutNav);
layoutNav();
$('sessionOpenBtn').addEventListener('click', () => {
  if (desktop.matches) {
    document.body.classList.remove('sessions-open');
    document.body.classList.toggle('rail-hidden');
  }
});
$('mobileNew').onclick = () => createSession();
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.body.classList.remove('sessions-open');
});
function setWorkspace(view) {
  if (view !== workspace) window.rememberPosition?.();
  window.toggleReading?.(false);
  if (workspace === 'screen' && view !== 'screen') window.stopSharing?.();
  workspace = view;
  document.body.classList.remove('sessions-open');
  $('videoWorkspace').hidden = view !== 'video';
  $('screenWorkspace').hidden = view !== 'screen';
  $('chatWorkspace').hidden = view !== 'chat';
  document.body.classList.toggle('video-view', view === 'video');
  if (view === 'video') renderJobs();
  syncStudio();
  if (view === 'chat') fitPrompt();
  window.scrollTo({ top: window.studioPosition?.() || 0, behavior: 'instant' });
  window.refreshChatQuickNav?.();
}
function goTo(view) {
  if (workspace === 'chat') window.rememberPosition?.();
  if (view === 'screen' && imageMode() && !requestInProgress && !readingPhotos) goTo('chat');
  if (view === 'video' || view === 'screen') {
    setWorkspace(view);
    return;
  }
  const image = view === 'image';
  if (imageMode() !== image) {
    if (requestInProgress || readingPhotos) {
      notify('请等当前请求或文件处理结束再切换模式。');
      return;
    }
    const next = sessions
      .filter((s) => {
        if (s.archivedAt || activeSessionId === s.id) return false;
        const mode = s.config?.providerModes?.[providerId()] || 'chat';
        const id = s.config?.modelChoices?.[modelListCacheKey(mode)]?.id || '';
        const isImage = mode === 'images' || (mode !== 'chat' && nativeImageModel(id));
        return image === isImage;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (next) switchSession(next.id);
    else if (
      $('messages').querySelector('.msg') ||
      state.pendingImages.length ||
      state.pendingFiles.length ||
      $('prompt').value
    )
      createSession();
    if (imageMode() !== image) {
      $('apiMode').value = image ? 'images' : 'chat';
      $('apiMode').dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  setWorkspace('chat');
}
for (const view of ['chat', 'image', 'video', 'screen']) $(view + 'ViewBtn').onclick = () => goTo(view);
document.querySelectorAll('[data-space]').forEach((b) => (b.onclick = () => goTo(b.dataset.space)));
function syncStudio() {
  const image = imageMode();
  const active = workspace === 'chat' && image ? 'image' : workspace;
  for (const view of ['chat', 'image', 'video', 'screen']) {
    const btn = $(view + 'ViewBtn');
    if (view === active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  const session = sessions.find((s) => s.id === activeSessionId);
  const filled = !!$('messages').querySelector('.msg,.image-result,.request-progress');
  $('threadTitle').hidden = !filled;
  $('threadName').textContent = session?.title || '新会话';
  $('crumb').textContent = {
    image: '图片创作',
    video: '视频创作',
    screen: '屏幕助手',
    chat: filled ? '对话' : '创作工作台',
  }[active];
  $('intro').hidden = filled;
  $('welcomeTitle').firstChild.nodeValue = image ? '图片创作' : '今天想创作什么？';
  $('ideaHeader').hidden = $('startCards').hidden = $('chatIdeas').hidden = image;
  $('imageIdeas').hidden = !image;
  $('chatWorkspace').classList.toggle('has-thread', filled);
  $('chatWorkspace').classList.toggle('picture', image);
  const video = workspace === 'video';
  const key = video ? videoConnection().key : $('apiKey').value.trim();
  const grsai = video || providerId() === 'grsai';
  const node = video ? videoConnection().baseUrl : grsaiOrigin();
  $('connectionBtn').classList.toggle('configured', !!key);
  $('connectionBtn').querySelector('span').textContent = key
    ? grsai
      ? 'Grsai · ' + (node.includes('dakka') ? '国内' : '全球')
      : 'Momo'
    : '配置 Key';
  $('connectionBtn').dataset.settings =
    video && ($('videoSource').value === 'own' || providerId() === 'momo') ? 'video' : 'connection';
  $('visionModel').textContent = canAskWithPhoto() && selectedModel() ? selectedModel() : '选择视觉模型';
  window.nativeStudio?.refreshReader?.();
  $('contextMode').textContent = $('apiMode').value === 'chat' ? '文字对话' : image ? '图片创作' : 'Gemini 原生';
  $('chatContext').title = selectedModel() || '选择模型';
  $('chatContext').disabled = requestInProgress;
  $('chatContext').classList.toggle('empty', !selectedModel());
  $('sessionDrawer').classList.toggle('archive', archivedView);
  $('sessionDrawer').classList.toggle('favorites', favoritesView);
  window.updateEntry?.(active, filled);
}
new MutationObserver(syncStudio).observe($('messages'), { childList: true });
new MutationObserver(syncStudio).observe($('sessionList'), { childList: true });
function fitPrompt() {
  const el = $('prompt');
  el.style.height = 'auto';
  if (el.scrollHeight) el.style.height = Math.min(el.scrollHeight + 2, Math.min(220, innerHeight * 0.28)) + 'px';
}
$('prompt').oninput = fitPrompt;
$('prompt').onfocus = () =>
  requestAnimationFrame(() => {
    if (
      document.activeElement === $('prompt') &&
      !requestInProgress &&
      !$('chatWorkspace').classList.contains('has-thread')
    )
      $('chatForm').scrollIntoView({ block: 'nearest' });
  });
if (window.ResizeObserver)
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--dock', $('composeDock').offsetHeight + 'px');
  }).observe($('composeDock'));
$('imageStart').onclick = () => $('imageFiles').click();
document.addEventListener('click', (e) => {
  const img = e.target.closest('.md-image,.attach-thumb img,.video-image-thumb img,#screenImagePreview');
  if (img) openImageLightbox(img.src, img.alt);
});
document.addEventListener('paste', (e) => {
  const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
  if (!files.length || document.querySelector('dialog[open]')) return;
  if (workspace === 'video' && frameMode) return;
  const input = $(
    workspace === 'screen' ? 'screenUploadInput' : workspace === 'video' ? 'videoImageFiles' : 'imageFiles'
  );
  if (input.matches(':disabled') || readingPhotos || (requestInProgress && workspace === 'chat')) return;
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  e.preventDefault();
  input.files = dt.files;
  input.dispatchEvent(new Event('change'));
});
const examples = {
  photo: '请帮我设计一组日系校园人像拍摄方案，分别用 35mm 和 85mm 镜头，列出场景、构图、光线和动作指导。',
  prompt: '请帮我把下面的构想优化成可以直接复制的生图提示词，补充构图、光线、色调和细节要求。我的构想是',
  script: '请为一支 30 秒的校园宣传片写拍摄分镜，逐镜列出时长、景别、运镜、转场和环境声。',
  dawn: '清晨的山谷，薄雾在墨绿色针叶林间流动，一叶小舟漂在平静的湖面，远处山峦层叠，温柔的金色逆光穿透空气，长焦风光摄影，低饱和，保留细腻的胶片颗粒。',
  sea: '日落时分，一艘白色帆船驶过泛着橘金色波光的海面，远处是淡紫色的岛屿，前景是深色的海岸岩石，复古旅行画报，留白构图。',
  orbit:
    '群山之上，一颗巨大的带环行星悬在靛蓝色夜空中，地平线透出粉紫色微光。微小的旅行者站在山脊，星光清澈，电影感超广角构图。',
  motion:
    '保持主体外观稳定，镜头从远景平稳向前推进，前景轻轻随风摆动。阳光从云隙间掠过，景深逐渐变浅，最后停在主体细节，保留自然环境声。',
};
document.querySelectorAll('[data-example]').forEach(
  (btn) =>
    (btn.onclick = () => {
      const key = btn.dataset.example;
      const target = key === 'motion' ? $('videoPrompt') : $('prompt');
      if (
        target.value.trim() &&
        !Object.values(examples).includes(target.value) &&
        !confirm('用示例替换当前草稿？')
      )
        return;
      target.value = examples[key];
      fitPrompt();
      target.focus();
      target.scrollIntoView({ block: 'nearest' });
    })
);
function openSettings(tab) {
  if (requestInProgress) {
    notify('当前对话正在生成，完成后即可修改设置。');
    return;
  }
  $('hub').close();
  const modal = $('settingsDetails');
  document
    .querySelectorAll('[data-tab]')
    .forEach((b) => b.setAttribute('aria-pressed', String(tab === b.dataset.tab)));
  document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = tab !== p.dataset.pane));
  if (!modal.open) modal.showModal();
  document.querySelector('.settings-content').scrollTop = 0;
  syncVideoUI();
  status(
    tab === 'models'
      ? modeDisplayName()
      : tab === 'connection'
        ? 'API Key 只保存在当前设备，不随备份迁移。'
        : '更改自动保存在本机。'
  );
}
document.querySelectorAll('[data-settings]').forEach((b) => (b.onclick = () => openSettings(b.dataset.settings)));
document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => openSettings(b.dataset.tab)));
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
$('applySettings').onclick = () => $('settingsDetails').close();
$('settingsDetails').addEventListener('close', () => {
  saveProviderProfile();
  syncVideoUI();
  saveVideoSettings();
  saveActiveSessionConfig();
  saveSettings();
  syncStudio();
  renderSessionList();
  if (!selectedModel() && $('apiKey').value.trim() && !$('modelsBtn').disabled)
    activateModeModels($('apiMode').value, { quiet: true });
});
$('activeProvider').addEventListener('change', syncVideoUI);
$('grsaiForVideo').onclick = () => {
  if (providerId() !== 'grsai') {
    $('activeProvider').value = 'grsai';
    $('activeProvider').dispatchEvent(new Event('change'));
  }
  openSettings('connection');
};
$('favoritesViewBtn').addEventListener('click', syncStudio);
syncStudio();
fitPrompt();
if (!window.nativeStudio && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      await reg?.update();
    } catch (e) {
      console.warn('离线缓存更新失败', e);
    }
  });
}

$('advancedImage').onclick = () => {
  syncCreator();
  $('renderError').textContent = '';
  $('renderSettings').showModal();
};
$('closeRender').onclick = () => {
  if ($('usePixels').checked) {
    try {
      grsaiImageOptions(selectedModel(), state.pendingImages);
    } catch (e) {
      $('renderError').textContent = e.message;
      return;
    }
  }
  $('renderSettings').close();
};
$('renderSettings').oninput = () => {
  $('renderError').textContent = '';
  updateRenderHint();
};
$('renderSettings').onchange = updateRenderHint;
for (const id of ['imageSize', 'aspectRatio']) {
  $(id).addEventListener('change', () => {
    syncCreator();
    saveActiveSessionConfig();
  });
}
$('messages').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="to-video"]');
  if (!button) return;
  const text =
    button.closest('.md-block')?.querySelector('code')?.textContent ||
    button.closest('.msg')?.querySelector('.msg-body')?._rawContent;
  if (!text?.trim()) return;
  if (videoBusy || readingVideoPhotos || readingMedia) return notify('请先结束素材处理或把视频转入后台。');
  if ($('videoPrompt').value.trim() && !confirm('用这段文字替换视频提示词？已有素材和分镜会保留。')) return;
  $('videoPrompt').value = text.trim();
  setWorkspace('video');
  $('videoPrompt').scrollIntoView({ block: 'center' });
  notify('已填入提示词，请检查分镜和素材后再生成。');
});
