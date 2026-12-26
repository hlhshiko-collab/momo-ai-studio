const VIDEO_SETTINGS_KEY = 'momo_ai_studio_video_settings_v1';
let videoBusy = false;
function videoSettings() {
  const saved = (() => {
    try {
      return JSON.parse(safeStoreGet(VIDEO_SETTINGS_KEY) || '{}');
    } catch (e) {
      return {};
    }
  })();
  return saved && typeof saved === 'object' ? saved : {};
}
function videoConnection() {
  if ($('videoSource').value === 'own')
    return { baseUrl: $('videoBaseUrl').value, key: $('videoApiKey').value.trim() };
  return { baseUrl: grsaiOrigin(), key: (providerConfig.profiles.grsai.apiKey || '').trim() };
}
function syncVideoUI() {
  const shared = $('videoSource').value === 'shared';
  for (const id of ['videoNodeField', 'videoKeyField']) $(id).hidden = shared;
  $('grsaiForVideo').hidden = !shared;
  $('videoSourceHint').textContent = shared
    ? '跟随 Grsai ' +
      (providerConfig.profiles.grsai.node === 'global' ? '全球' : '国内') +
      '节点。切换至 Momo 聊天不影响视频。'
    : '使用独立的 Grsai 视频配置。';
}
function saveVideoSettings() {
  const rememberSettings = $('videoRememberSettings').checked;
  const rememberKey = $('videoRememberKey').checked;
  const data = {
    source: $('videoSource').value,
    rememberSettings,
    rememberKey,
    apiKey: rememberKey ? $('videoApiKey').value : '',
  };
  if (rememberSettings)
    Object.assign(data, {
      baseUrl: $('videoBaseUrl').value,
      aspectRatio: $('videoAspect').value,
      resolution: $('videoResolution').value,
      duration: $('videoDuration').value,
    });
  safeStoreSet(VIDEO_SETTINGS_KEY, JSON.stringify(data));
}
function restoreVideoSettings() {
  const cfg = videoSettings();
  $('videoSource').value = cfg.source === 'own' || (!cfg.source && (cfg.apiKey || cfg.baseUrl)) ? 'own' : 'shared';
  syncVideoUI();
  $('videoRememberSettings').checked = cfg.rememberSettings !== false;
  if (cfg.rememberSettings !== false) {
    if (cfg.baseUrl) $('videoBaseUrl').value = cfg.baseUrl;
    if (cfg.aspectRatio) $('videoAspect').value = cfg.aspectRatio;
    if (cfg.resolution) $('videoResolution').value = cfg.resolution;
    if (cfg.duration) $('videoDuration').value = cfg.duration;
  }
  $('videoRememberKey').checked = cfg.rememberKey === true;
  if (cfg.rememberKey && typeof cfg.apiKey === 'string') $('videoApiKey').value = cfg.apiKey;
}
function videoStatus(message) {
  $('videoStatus').textContent = message;
}
function showVideoResult(url) {
  const root = $('videoOutput');
  root.replaceChildren();
  const player = document.createElement('video');
  player.controls = true;
  player.playsInline = true;
  player.preload = 'metadata';
  player.src = url;
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = '打开视频原文件';
  link.style.color = 'var(--accent)';
  link.style.fontWeight = '700';
  const download = document.createElement('a');
  download.href = url;
  download.download = 'ai-studio-video.mp4';
  download.target = '_blank';
  download.rel = 'noopener';
  download.onclick = async (event) => {
    event.preventDefault();
    if (download.dataset.pending) return;
    download.dataset.pending = '1';
    download.textContent = '下载中…';
    try {
      const response = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (!response.ok) throw Error();
      const local = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = local;
      a.download = download.download;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(local), 30000);
    } catch {
      videoStatus('请点「打开视频原文件」，在浏览器菜单里选择下载。');
    } finally {
      delete download.dataset.pending;
      download.textContent = '下载视频';
    }
  };
  download.textContent = '下载视频';
  download.style.color = 'var(--accent)';
  download.style.fontWeight = '700';
  root.append(player, link, download);
}
function renderVideoProgress(progress, message) {
  const root = $('videoOutput');
  root.replaceChildren();
  const task = document.createElement('div');
  task.className = 'video-task';
  const head = document.createElement('div');
  head.className = 'video-task-head';
  const label = document.createElement('span');
  label.textContent = 'WAN 3.0 任务';
  const pct = document.createElement('span');
  pct.textContent = Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) + '%' : '处理中';
  head.append(label, pct);
  const rail = document.createElement('div');
  rail.className = 'video-progress';
  const bar = document.createElement('span');
  bar.style.width = (Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0) + '%';
  rail.append(bar);
  const detail = document.createElement('div');
  detail.className = 'video-muted';
  detail.textContent = message;
  task.append(head, rail, detail);
  root.append(task);
}
const videoReferenceImages = [];
let readingVideoPhotos = false;
let videoSelectionFailed = false;
function videoPhotoNotice(message, error = false) {
  const notice = $('videoImageFeedback');
  notice.hidden = !message;
  notice.textContent = message;
  notice.classList.toggle('error', error);
}
function renderVideoReferenceImages() {
  const root = $('videoImagePreview');
  root.replaceChildren();
  const count = videoReferenceImages.length;
  const converted = videoReferenceImages.some((item) => item.converted);
  $('videoImageCount').textContent = count
    ? '图生视频 · 已选 ' + count + '/10 张' + (converted ? '（含 JPEG 副本）' : '')
    : videoSelectionFailed
      ? '未成功添加参考图'
      : '未选图 · 文生视频';
  videoReferenceImages.forEach((item, index) => {
    const wrap = document.createElement('div');
    wrap.className = 'video-image-thumb';
    const img = document.createElement('img');
    img.src = item.dataUrl;
    img.alt = item.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', '移除 ' + item.name);
    remove.addEventListener('click', () => {
      videoReferenceImages.splice(index, 1);
      videoPhotoNotice('');
      renderVideoReferenceImages();
    });
    const name = document.createElement('span');
    name.textContent = item.name;
    wrap.append(img, remove, name);
    root.append(wrap);
  });
  updateVideoPhotoControls();
}
$('videoImagePickBtn').addEventListener('click', () => $('videoImageFiles').click());
$('videoImageClearBtn').addEventListener('click', () => {
  videoReferenceImages.length = 0;
  videoSelectionFailed = false;
  videoPhotoNotice('');
  renderVideoReferenceImages();
});
$('videoImageFiles').addEventListener('change', async (event) => {
  const input = event.currentTarget;
  const files = Array.from(input.files || []);
  if (!files.length || readingVideoPhotos || videoBusy) return;
  const warnings = [];
  readingVideoPhotos = true;
  updateVideoPhotoControls();
  try {
    for (const [index, file] of files.entries()) {
      if (videoReferenceImages.length >= 10) {
        warnings.push('最多添加 10 张，其余图片未加入。');
        break;
      }
      videoPhotoNotice('正在读取参考图 ' + (index + 1) + ' / ' + files.length + '…');
      const used = videoReferenceImages.reduce((sum, item) => sum + item.size, 0);
      try {
        const { name, dataUrl, size, converted } = await preparePhoto(file, 14 * 1024 * 1024 - used);
        videoReferenceImages.push({ name, dataUrl, size, converted });
        videoSelectionFailed = false;
        renderVideoReferenceImages();
      } catch (error) {
        warnings.push((file.name || '照片') + ' · ' + error.message);
      }
    }
  } finally {
    input.value = '';
    readingVideoPhotos = false;
    // Never turn a rejected photo selection into an unintended paid text-only job.
    videoSelectionFailed = !videoReferenceImages.length;
    videoPhotoNotice(warnings.join(' '), warnings.length > 0);
    renderVideoReferenceImages();
    if (document.body.classList.contains('video-view')) {
      const target = warnings.length ? $('videoImageFeedback') : $('videoImagePreview').lastElementChild;
      target?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  }
});

// Free references and first/last frames retain separate drafts. Never mix the two payloads.
const refs = { firstFrame: null, lastFrame: null, audios: [], videos: [] };
let frameMode = false,
  readingMedia = false,
  mediaError = '';
function secondsOfVideo() {
  return refs.videos.reduce((n, v) => n + v.seconds, 0);
}
function updateVideoPhotoControls() {
  const count = videoReferenceImages.length;
  const locked = readingVideoPhotos || readingMedia || videoBusy;
  $('videoInputs').disabled = locked;
  $('refMix').disabled = $('refFrames').disabled = locked;
  $('videoImageClearBtn').hidden = !count && !videoSelectionFailed;
  $('videoImageClearBtn').textContent = count ? '清空图片' : '改用文生视频';
  const failed = !frameMode && videoSelectionFailed;
  const incomplete = frameMode && !refs.firstFrame && !refs.lastFrame;
  $('videoGenerateBtn').disabled = locked || failed || incomplete || !!mediaError;
  const type = frameMode
    ? '首尾帧'
    : count
      ? count + ' 张参考图'
      : refs.videos.length || refs.audios.length
        ? '多媒体参考'
        : '文生视频';
  $('videoGenerateBtn').textContent = videoBusy
    ? '正在生成视频…'
    : locked
      ? '正在读取素材…'
      : mediaError
        ? '请先确认素材'
        : failed
          ? '请重新选图或改用文生视频'
          : incomplete
            ? '请添加首帧或尾帧'
            : '生成视频 · ' + type;
  const seconds = secondsOfVideo();
  $('costNote').textContent =
    '生成 ' +
    $('videoDuration').value +
    ' 秒' +
    (seconds ? ' ＋ 参考视频 ' + seconds.toFixed(2) + ' 秒' : '') +
    '，按 ' +
    $('videoResolution').value +
    ' 计费。参考视频也会计费。';
}
function switchRefs(frames) {
  if (videoBusy || readingMedia || readingVideoPhotos) return;
  frameMode = frames;
  $('mixPanel').hidden = frames;
  $('framesPanel').hidden = !frames;
  $('refMix').setAttribute('aria-pressed', String(!frames));
  $('refFrames').setAttribute('aria-pressed', String(frames));
  $('mediaHelp').textContent =
    (frames ? '' : '图片最多 10 张，共 14 MB。音频最多 5 段，每段最长 15 秒。') +
    'MP4 最多 5 段，合计不超过 15 秒。';
  showMediaError('');
}
$('refMix').onclick = () => switchRefs(false);
$('refFrames').onclick = () => switchRefs(true);
function showMediaError(message) {
  mediaError = message;
  const root = $('mediaNote');
  root.textContent = message;
  if (message) root.append(createButton('忽略此文件', () => showMediaError('')));
  updateVideoPhotoControls();
}
function renderRefs() {
  for (const [kind, target] of [
    ['firstFrame', 'firstPreview'],
    ['lastFrame', 'lastPreview'],
    ['audios', 'sounds'],
    ['videos', 'clips'],
  ]) {
    const root = $(target);
    root.replaceChildren();
    const frame = kind.endsWith('Frame');
    const items = frame ? (refs[kind] ? [refs[kind]] : []) : refs[kind];
    items.forEach((item, i) => {
      const wrap = document.createElement('div');
      wrap.className = frame ? 'video-image-thumb' : 'media-ref';
      const preview = document.createElement(frame ? 'img' : kind === 'videos' ? 'video' : 'audio');
      preview.src = item.dataUrl;
      if (frame) preview.alt = item.name;
      else {
        preview.controls = true;
        preview.playsInline = true;
        preview.preload = 'metadata';
      }
      const label = document.createElement('span');
      label.textContent = item.name + (frame ? '' : ' · ' + item.seconds.toFixed(2) + ' 秒');
      const remove = createButton('×', () => {
        if (frame) refs[kind] = null;
        else refs[kind].splice(i, 1);
        renderRefs();
        updateVideoPhotoControls();
      });
      remove.setAttribute('aria-label', '移除 ' + item.name);
      wrap.append(preview, remove, label);
      root.append(wrap);
    });
  }
}
async function mediaDuration(file, kind) {
  if (kind === 'videos') {
    const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (
      (file.type !== 'video/mp4' && !/\.mp4$/i.test(file.name)) ||
      header.slice(4, 8) !== 'ftyp' ||
      /qt  |heic|avif/.test(header)
    )
      throw Error('仅支持 MP4 视频。');
  }
  const el = document.createElement(kind === 'videos' ? 'video' : 'audio');
  const url = URL.createObjectURL(file);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      const fail = () => reject(Error('无法读取媒体时长，请换用手机能播放的文件。'));
      el.onloadedmetadata = () => (Number.isFinite(el.duration) && el.duration > 0 ? resolve(el.duration) : fail());
      el.onerror = fail;
      timer = setTimeout(fail, 12000);
      el.preload = 'metadata';
      el.src = url;
    });
  } finally {
    clearTimeout(timer);
    el.onerror = el.onloadedmetadata = null;
    el.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
for (const [pick, kind] of [
  ['firstPick', 'firstFrame'],
  ['lastPick', 'lastFrame'],
  ['soundPick', 'audios'],
  ['clipPick', 'videos'],
]) {
  $(pick).onclick = () => $(kind).click();
  $(kind).onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || videoBusy || readingMedia || readingVideoPhotos) return;
    readingMedia = true;
    showMediaError('');
    videoStatus('正在读取素材…');
    try {
      for (const file of files) {
        if (kind.endsWith('Frame')) {
          refs[kind] = await preparePhoto(file, 10 * 1024 * 1024);
        } else {
          if (refs[kind].length >= 5) throw Error('每种媒体最多 5 段。');
          const used = [...refs.videos, ...refs.audios].reduce((n, x) => n + x.size, 0);
          if (used + file.size > 64 * 1024 * 1024)
            throw Error('为避免浏览器内存不足，音视频总大小请控制在 64 MB 内。');
          const seconds = await mediaDuration(file, kind);
          if (kind === 'audios' && seconds > 15) throw Error('每段音频不能超过 15 秒。');
          if (kind === 'videos' && seconds + secondsOfVideo() > 15) throw Error('参考视频总时长不能超过 15 秒。');
          refs[kind].push({ name: file.name, size: file.size, seconds, dataUrl: await fileToDataUrl(file) });
        }
      }
      videoStatus('素材已就绪，点击生成后上传。');
    } catch (err) {
      showMediaError(err.message);
      videoStatus('部分素材未加入，请检查预览。');
    } finally {
      e.target.value = '';
      readingMedia = false;
      renderRefs();
      updateVideoPhotoControls();
    }
  };
}
function useImageForVideo(src) {
  if (videoBusy || readingVideoPhotos || readingMedia) return notify('视频正在处理，请稍后添加。');
  if (videoReferenceImages.length >= 10) return notify('已选 10 张，请先移除部分参考图。');
  const size = src.startsWith('data:') ? Math.ceil(src.split(',')[1].length * 0.75) : 0;
  if (size + videoReferenceImages.reduce((n, x) => n + x.size, 0) > 14 * 1024 * 1024)
    return notify('参考图合计超过 14 MB，请先压缩。');
  if (!videoReferenceImages.some((x) => x.dataUrl === src))
    videoReferenceImages.push({ name: '生成图片', dataUrl: src, size });
  videoSelectionFailed = false;
  videoPhotoNotice('');
  switchRefs(false);
  renderVideoReferenceImages();
  setWorkspace('video');
}
function videoPayload() {
  const payload = {
    model: 'wan-3.0',
    prompt: $('videoPrompt').value.trim(),
    aspectRatio: $('videoAspect').value,
    resolution: $('videoResolution').value,
    duration: Number($('videoDuration').value),
    replyType: 'async',
  };
  if (!payload.prompt) throw Error('请先填写视频提示词。');
  if (
    !Number.isInteger(payload.duration) ||
    payload.duration < 2 ||
    payload.duration > 30 ||
    !payload.aspectRatio ||
    !payload.resolution
  )
    throw Error('请确认比例、分辨率与时长。');
  if (frameMode) {
    if (!refs.firstFrame && !refs.lastFrame) throw Error('请选择首帧或尾帧。');
    if (refs.firstFrame) payload.firstFrame = refs.firstFrame.dataUrl;
    if (refs.lastFrame) payload.lastFrame = refs.lastFrame.dataUrl;
  } else {
    if (videoReferenceImages.length) payload.images = videoReferenceImages.map((i) => i.dataUrl);
    if (refs.audios.length) payload.audios = refs.audios.map((i) => i.dataUrl);
  }
  if (refs.videos.length) payload.videos = refs.videos.map((i) => ({ url: i.dataUrl }));
  const seed = $('videoSeed').value;
  if ($('videoSeed').validity.badInput || (seed && !Number.isSafeInteger(Number(seed))))
    throw Error('随机种子请填整数。');
  if (seed) payload.seed = Number(seed);
  return payload;
}
async function runVideoTask(t, connection, payload = null) {
  if (videoBusy) return;
  videoBusy = true;
  updateVideoPhotoControls();
  renderJobs();
  const start = Date.now();
  const timer = setInterval(
    () => ($('videoTime').textContent = '已等待 ' + formatElapsed(Date.now() - start)),
    300
  );
  videoStatus(payload ? '正在提交视频…' : '正在查询原任务…');
  renderVideoProgress(null, '正在连接 Grsai…');
  $('videoOutput').scrollIntoView({ block: 'nearest' });
  try {
    const urls = await trackJob(
      t,
      connection,
      (progress, label) => {
        renderVideoProgress(progress, label);
        videoStatus(label + (progress == null ? '' : ' ' + progress + '%') + ' · 可从生成任务继续查询');
      },
      payload
    );
    showVideoResult(urls[0]);
    videoStatus(
      '视频已生成' + (Number.isFinite(t.usage?.credits) ? ' · ' + t.usage.credits + ' 积分' : '') + '，请及时下载。'
    );
  } catch (e) {
    videoStatus(e.message);
    $('videoOutput').textContent = e.message;
  } finally {
    clearInterval(timer);
    $('videoTime').textContent = t.elapsed
      ? '耗时 ' + formatElapsed(t.elapsed)
      : '本次等待 ' + formatElapsed(Date.now() - start);
    videoBusy = false;
    updateVideoPhotoControls();
    renderJobs();
  }
}
$('videoGenerateBtn').onclick = async () => {
  if ($('videoGenerateBtn').disabled) return;
  try {
    const payload = videoPayload(),
      connection = videoConnection();
    if (!connection.key) {
      openSettings($('videoSource').value === 'shared' && providerId() === 'grsai' ? 'connection' : 'video');
      status('请先设置 Grsai API Key 或选择独立视频配置。');
      return;
    }
    saveVideoSettings();
    await runVideoTask(
      {
        kind: 'video',
        prompt: payload.prompt,
        createdAt: Date.now(),
        duration: payload.duration,
        resolution: payload.resolution,
      },
      connection,
      payload
    );
  } catch (e) {
    videoStatus(e.message);
  }
};
for (const id of [
  'videoBaseUrl',
  'videoAspect',
  'videoResolution',
  'videoDuration',
  'videoRememberKey',
  'videoRememberSettings',
  'videoApiKey',
  'videoSource',
]) {
  $(id).onchange = () => {
    syncVideoUI();
    saveVideoSettings();
    updateVideoPhotoControls();
  };
}
restoreVideoSettings();
renderVideoReferenceImages();
renderJobs();
