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
  window.nativeStudio = Object.freeze({ external });
  const id = (key) => document.getElementById(key);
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
    if (view === 'video' && shared.files.length && frameMode && !confirm('切换到自由参考模式并添加图片？')) return;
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
      if (msg.op === 'open' && ['chat', 'image', 'video', 'screen'].includes(msg.message)) goTo(msg.message);
      else if (msg.op === 'share') present(msg);
      else if (saving && msg.id === saving.id) {
        if (msg.op === 'next') nextChunk();
        else if (msg.op === 'saved') {
          saving = null;
          if (id('settingsDetails').open) status(msg.message);
        }
      }
    };
    id('incoming').addEventListener('close', () => {
      if (!busy) release();
    });
    targets().forEach((btn) => (btn.onclick = () => accept(btn.dataset.receive)));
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
