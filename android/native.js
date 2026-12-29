// Only the bundled entry page receives the Android WebMessagePort.
(() => {
  if (window !== top || location.href !== 'https://appassets.androidplatform.net/index.html') return;
  document.documentElement.classList.add('native-app');
  let port,
    shared,
    saving,
    busy = false;
  const send = (msg) => port.postMessage(JSON.stringify(msg));
  const external = (url) => {
    if (port && /^https:\/\//i.test(url)) send({ op: 'external', url });
  };
  const id = (key) => document.getElementById(key);
  // This file only runs in the bundled app. No page timers and no background WebView needed.
  let floating = true;
  let reader = { state: 'idle', message: '' };
  let mode = 'hd';
  const readerModeKey = 'studio_reader_quality';
  try {
    const saved = localStorage.getItem(readerModeKey);
    if (['compact', 'local'].includes(saved)) mode = saved;
  } catch {}
  function chooseQuality(next) {
    if (reader.state !== 'idle') return;
    mode = next;
    try {
      localStorage.setItem(readerModeKey, mode);
    } catch {}
    refreshReader();
  }
  function refreshReader() {
    if (!port) return;
    const active = reader.state === 'active';
    const pending = reader.state === 'starting';
    const local = active ? reader.localOnly : mode === 'local';
    const field = (name, hide) => (id(name).hidden = hide);
    field('readerTabs', false);
    id('manualTab').setAttribute('aria-pressed', String(!floating));
    id('readerTab').setAttribute('aria-pressed', String(floating));
    id('readerTab').textContent = active ? '悬浮识屏 · 已开' : '悬浮识屏';
    ['manualScreen', 'manualHint', 'screenAskBtn'].forEach((key) => field(key, floating));
    ['readerInfo', 'readerAction', 'readerHint'].forEach((key) => field(key, !floating));
    ['screenInstructions', 'visionModel'].forEach((key) => field(key, floating && (active || local)));
    field('readerDisclosure', !floating || active);
    field('readerQuality', active);
    for (const [key, value] of [['readerHD', 'hd'], ['readerLocal', 'local'], ['readerCompact', 'compact']]) {
      id(key).disabled = pending;
      id(key).setAttribute('aria-pressed', String(mode === value));
    }
    id('readerQualityHint').textContent = local
      ? '在手机上提取简体中文，可直接复制。无需 Key，不调用 AI。'
      : mode === 'hd'
        ? '适合课件和小字。优先发送高清原图，附上本机识别的文字，可点「查看原文」核对。'
        : '只发较小的 JPEG 图片和问题，适合网络慢或高清请求失败时。';
    const provider =
      providerId() === 'momo' ? 'Momo' : grsaiOrigin().includes('dakka') ? 'Grsai 国内' : 'Grsai 全球';
    id('readerDisclosure').textContent =
      (local ? '画面和识别结果仅在本机处理。' :
        '点球后向 ' + provider + ' 发送一张图、问题' + (mode === 'hd' ? '和提取的文字' : '') + '，可能计费。') +
      '小窗内容可被系统截屏，请避开敏感信息。';
    id('readerTitle').textContent = active ? '悬浮识屏已开启' : local ? '提取屏幕文字' : '点一下，读懂当前画面';
    id('readerSummary').textContent = active
      ? local ? '本机识字 · 不上传' : reader.provider + ' · ' + reader.model + ' · ' + (reader.hd === false ? '兼容模式' : '图文增强')
      : '切到其他应用，轻点悬浮球识屏。收起后可看进度和用时。';
    id('readerPrompt').hidden = !active || local;
    id('readerPrompt').textContent = active && !local ? '本次问题 · ' + reader.question : '';
    id('readerInfo').dataset.state = id('readerAction').dataset.state = reader.state;
    id('readerNotice').textContent =
      reader.message || (active ? '切到目标应用，点取景图标读屏。黄弧表示等待，绿弧表示回复中。' : '');
    id('readerHint').textContent = active
      ? '✓ 已完成，! 未完成。点圆环查看详情，不会重复读屏。拖动可换边，长按可查看上次回答或结束。锁屏或停止共享会结束本次识屏。'
      : '请允许悬浮窗，再按提示授权。可选时建议只共享目标应用。锁屏即结束，不保存截图，不录音。';
    id('readerAction').disabled = pending;
    id('readerAction').textContent = active ? '结束悬浮识屏' : pending ? '等待授权…' : '开启悬浮球';
  }
  function switchReader(show) {
    floating = show;
    refreshReader();
  }
  function startReader(event) {
    if (!port || !event.isTrusted || !floating || workspace !== 'screen' || reader.state === 'starting')
      return;
    if (reader.state === 'active') {
      send({ op: 'readerStop' });
      return;
    }
    if (mode === 'local') {
      reader = { state: 'starting', message: '请按提示允许悬浮窗和屏幕共享。' };
      refreshReader();
      try { send({ op: 'readerStart', localOnly: true }); }
      catch {
        reader = { state: 'idle', message: '未能开启本机识字，请重新打开应用。' };
        refreshReader();
      }
      return;
    }
    const key = id('apiKey').value.trim();
    const model = selectedModel();
    if (!key) {
      openSettings('connection');
      status('请先填写当前服务商的 API Key。');
      return;
    }
    if (!canAskWithPhoto() || !model || nativeImageModel(model)) {
      openSettings('models');
      status('悬浮识屏需要支持图片输入的对话模型。');
      return;
    }
    const question = id('screenQuestion').value.trim() || '请结合画面主体、关键细节和可读文字讲解重点。';
    if (question.length > 4000) {
      id('readerNotice').textContent = '请将问题缩短至 4000 字以内。';
      return;
    }
    try {
      const kind = isGeminiChat() ? 'gemini' : useResponses() ? 'responses' : 'chat';
      const url =
        kind === 'gemini'
          ? geminiEndpoint(model).replace(':generateContent', ':streamGenerateContent') + '?alt=sse'
          : base() + (kind === 'responses' ? '/responses' : '/chat/completions');
      const dest = new URL(url);
      if (dest.protocol !== 'https:' || dest.username || dest.password || dest.hash) throw Error();
      reader = { state: 'starting', message: '请按提示允许显示悬浮窗和共享画面。' };
      refreshReader();
      send({ op: 'readerStart', provider: providerId(), kind, url, model, key, question, hd: mode === 'hd' });
    } catch {
      reader = { state: 'idle', message: '请检查 HTTPS 服务地址，并在应用中重试。' };
      refreshReader();
    }
  }
  window.nativeStudio = Object.freeze({ external, refreshReader });
  const release = () => {
    if (!shared) return;
    shared = null;
    id('incomingName').textContent = '';
    send({ op: 'release' });
  };
  const targets = () => document.querySelectorAll('[data-receive]');
  const photo = (item) =>
    /^image\//i.test(item.type) || /\.(?:png|jpe?g|heic|heif|webp|avif|bmp|gif)$/i.test(item.name);
  function present(message) {
    shared = message;
    const { text, files } = message;
    const images = files.every(photo);
    const docs = files.every((item) => !photo(item));
    const names = files.map((item) => item.name).join('、');
    id('incomingName').textContent = names || text.slice(0, 150) + (text.length > 150 ? '…' : '');
    let available = 0;
    for (const btn of targets()) {
      const view = btn.dataset.receive;
      const accept =
        view === 'chat'
          ? (images && files.length <= 4) || (docs && files.length <= AttachmentLimits.count)
          : images &&
            (view === 'screen'
              ? files.length === 1
              : view === 'image'
                ? files.length <= 4
                : files.length <= videoSpec().images);
      btn.hidden = !accept;
      btn.disabled = false;
      if (accept) available++;
    }
    id('incomingState').textContent = available
      ? '先加入草稿，确认后再发送给 AI。'
      : '请分批分享。对话每次最多添加 4 张图，图片与文档请分开选择。';
    id('incoming').showModal();
  }
  async function read(item, limit) {
    if (!/^\/incoming\/[0-9a-f-]{36}$/.test(item.path)) throw Error('分享地址无效。');
    const response = await fetch(item.path, { redirect: 'error', cache: 'no-store' });
    if (!response.ok || !response.body) throw Error('分享已过期，请重新选择。');
    const reader = response.body.getReader(),
      chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > limit) {
        await reader.cancel();
        throw Error('分享总大小不能超过 64 MB。');
      }
      chunks.push(value);
    }
    if (!size || (item.size > 0 && size !== item.size)) throw Error('文件不完整，请从应用内重新选择。');
    return new File(chunks, item.name, { type: item.type || '' });
  }
  async function accept(view) {
    if (!shared || busy) return;
    const dialog = id('incoming'),
      stateNote = id('incomingState');
    const blocked = () =>
      view === 'video' ? videoBusy || readingMedia || readingVideoPhotos : requestInProgress || readingPhotos;
    if (blocked()) {
      stateNote.textContent = '请等待当前请求或文件处理完成。';
      return;
    }
    if (view === 'screen' && screenLatestImage && !confirm('替换上次选择的截图？')) return;
    if (view === 'video' && shared.files.length && frameMode && !confirm('切换到自由参考模式并添加图片？'))
      return;
    busy = true;
    targets().forEach((btn) => (btn.disabled = true));
    try {
      const { text, files } = shared;
      const dt = new DataTransfer();
      let remain = 64 * 1024 * 1024;
      for (const item of files) {
        stateNote.textContent = '正在读取 ' + item.name;
        const file = await read(item, remain);
        remain -= file.size;
        dt.items.add(file);
        if (!dialog.open) return;
      }
      if (blocked() || !dialog.open) return;
      dialog.close();
      for (const el of document.querySelectorAll('dialog[open]')) el.close();
      goTo(view);
      if (view === 'screen') switchReader(false);
      const input = id(view === 'video' ? 'videoPrompt' : view === 'screen' ? 'screenQuestion' : 'prompt');
      if (text.trim()) {
        input.value = (input.value.trim() ? input.value + '\n' : '') + text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (files.length) {
        if (view === 'video' && frameMode) switchRefs(false);
        const dest = id(
          view === 'screen'
            ? 'screenUploadInput'
            : view === 'video'
              ? 'videoImageFiles'
              : photo(files[0])
                ? 'imageFiles'
                : 'documentFiles'
        );
        dest.files = dt.files;
        dest.dispatchEvent(new Event('change', { bubbles: true }));
      }
      requestAnimationFrame(() =>
        (view === 'video' && files.length
          ? id('mixPanel')
          : view === 'screen'
            ? id('screenWorkspace')
            : input
        ).scrollIntoView({ block: 'center' })
      );
    } catch (error) {
      dialog.close();
      notify(error.message || '请从应用内重新选择素材。');
    } finally {
      busy = false;
      release();
    }
  }
  function nextChunk() {
    const { id, offset, blob } = saving;
    const part = blob.slice(offset, offset + 128 * 1024);
    saving.offset += part.size;
    const reader = new FileReader();
    reader.onload = () => send({ op: 'chunk', id, content: String(reader.result).split(',')[1] });
    reader.onerror = () => send({ op: 'abort', id });
    reader.readAsDataURL(part);
  }
  addEventListener('message', (e) => {
    if (port || e.data !== 'studio-port' || !e.ports?.[0]) return;
    port = e.ports[0];
    port.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.op === 'readerState') {
        if (!msg.message && reader.state === msg.state) msg.message = reader.message;
        reader = msg;
        refreshReader();
      } else if (msg.op === 'open' && ['chat', 'image', 'video', 'screen'].includes(msg.message)) {
        if (msg.message === 'screen') switchReader(true);
        goTo(msg.message);
      } else if (msg.op === 'share') present(msg);
      else if (saving && msg.id === saving.id) {
        if (msg.op === 'next') nextChunk();
        else if (msg.op === 'saved') {
          saving = null;
          if (id('settingsDetails').open) status(msg.message);
        }
      }
    };
    id('incoming').addEventListener('close', () => {
      if (!busy && !id('incoming').open) release();
    });
    targets().forEach((btn) => (btn.onclick = () => accept(btn.dataset.receive)));
    id('readerTab').onclick = () => switchReader(true);
    id('manualTab').onclick = () => switchReader(false);
    id('readerAction').onclick = startReader;
    id('readerHD').onclick = () => chooseQuality('hd');
    id('readerLocal').onclick = () => chooseQuality('local');
    id('readerCompact').onclick = () => chooseQuality('compact');
    id('screenUploadInput').addEventListener('change', () => switchReader(false));
    for (const name of ['apiKey', 'baseUrl', 'grsaiNode', 'activeProvider']) {
      id(name).addEventListener('change', () => {
        if (reader.state === 'active' && !reader.localOnly) send({ op: 'readerStop' });
      });
    }
    refreshReader();
    if (typeof window.studioBack === 'function') send({ op: 'ready' });
  });
  document.addEventListener(
    'click',
    async (e) => {
      const a = e.target.closest('a[href]');
      if (!a) return;
      if (!a.hasAttribute('download')) {
        if (/^https:\/\//i.test(a.href)) {
          e.preventDefault();
          external(a.href);
        }
        return;
      }
      if (!/^(blob:|data:)/.test(a.href)) return; // Video URLs have their own download handler.
      e.preventDefault();
      if (!port || saving) {
        notify('请稍候再保存。');
        return;
      }
      const token = String(Date.now());
      saving = { id: token, offset: 0 };
      try {
        const res = await fetch(a.href);
        if (!res.ok) throw Error();
        saving.blob = await res.blob();
        send({ op: 'save', id: token, size: saving.blob.size, name: a.download });
      } catch {
        saving = null;
        notify('无法读取要保存的文件。');
      }
    },
    true
  );
})();
