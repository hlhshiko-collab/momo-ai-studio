const VIDEO_SETTINGS_KEY = 'momo_ai_studio_video_settings_v1';
let videoBusy = false;
let activeVideo = 'wan-3.0';
const videoSpec = () => videoCatalog[activeVideo];
const perModel = new Map();
const clipsEnabled = () => videoSpec().videos !== 0 && !(frameMode && videoSpec().framesAlone);
const photoBudget = () => (activeVideo === 'happywan' ? 32 : 14);
function videoOptions() {
  return {
    aspectRatio: $('videoAspect').value,
    resolution: $('videoResolution').value,
    duration: $('videoDuration').value,
    audio: $('generateAudio').checked,
    promptSkill: $('promptSkill').checked,
  };
}
function durationLimit() {
  return videoSpec().pair && $('videoResolution').value === '1080p' ? 10 : videoSpec().max;
}
function setDurations(value) {
  const start = videoSpec().min,
    end = durationLimit();
  const duration = Math.max(start, Math.min(end, Number(value) || 10));
  setChoices(
    $('videoDuration'),
    Array.from({ length: end - start + 1 }, (_, i) => i + start),
    duration,
    (v) => v + ' 秒'
  );
  if (+value > 0 && +value !== duration)
    notify('当前规格支持 ' + start + '–' + end + ' 秒，已调为 ' + duration + ' 秒。');
}
function selectVideo(id, restored = null) {
  if (!Object.hasOwn(videoCatalog, id) || videoBusy || readingMedia || readingVideoPhotos) return;
  if (!restored && id === activeVideo) return;
  const current = videoOptions();
  if (!restored) perModel.set(activeVideo, current);
  const cfg = restored || perModel.get(id) || { ...current, audio: true, promptSkill: true };
  activeVideo = id;
  const spec = videoSpec();
  for (const btn of $('videoModels').children)
    btn.setAttribute('aria-pressed', String(btn.dataset.videoModel === id));
  $('activeVideoName').textContent = spec.name;
  $('modelTip').textContent = spec.tip;
  const aspect = spec.pair
    ? ['9:16', '3:4', 'portrait'].includes(cfg.aspectRatio)
      ? 'portrait'
      : 'landscape'
    : { landscape: '16:9', portrait: '9:16' }[cfg.aspectRatio] || cfg.aspectRatio;
  setChoices(
    $('videoAspect'),
    spec.ratios,
    aspect,
    (r) => ({ landscape: '横屏', portrait: '竖屏', adaptive: '自适应' })[r] || r
  );
  setChoices($('videoResolution'), spec.resolutions, cfg.resolution, (r) => (r === '2k' ? '2K' : r));
  setDurations(cfg.duration);
  $('generateAudio').checked = cfg.audio !== false;
  $('promptSkill').checked = cfg.promptSkill !== false;
  $('audioToggle').hidden = !spec.wan;
  $('skillToggle').hidden = !spec.pair;
  $('videoSwitches').hidden = !spec.wan && !spec.pair;
  switchRefs(frameMode);
  renderVideoReferenceImages();
  renderRefs();
  if (!restored) saveVideoSettings();
}
function setupVideoModels() {
  for (const [id, spec] of Object.entries(videoCatalog)) {
    const button = createButton('', () => selectVideo(id));
    button.dataset.videoModel = id;
    const title = document.createElement('b'),
      detail = document.createElement('small');
    title.textContent = spec.name;
    detail.textContent = spec.use + ' · ' + spec.max + 's';
    button.append(title, detail);
    $('videoModels').append(button);
  }
}
function referenceConflict() {
  const spec = videoSpec();
  if (!frameMode) {
    if (videoReferenceImages.length > spec.images)
      return '当前模型最多 ' + spec.images + ' 张图片，请移除多余的图片或切换模型。';
    if (videoReferenceImages.reduce((n, x) => n + x.size, 0) > photoBudget() * 1024 * 1024)
      return '当前模式请将图片控制在 ' + photoBudget() + ' MB 内。';
    if (refs.audios.length > spec.audios) return '当前模型最多 ' + spec.audios + ' 段音频，请移除多余的音频。';
    if (spec.secondsPerAudio && refs.audios.some((v) => v.seconds > spec.secondsPerAudio))
      return '单段音频不能超过 ' + spec.secondsPerAudio + ' 秒。';
    if (spec.audioTime && refs.audios.reduce((n, v) => n + v.seconds, 0) > spec.audioTime)
      return '音频总时长不能超过 ' + spec.audioTime + ' 秒。';
  }
  if (clipsEnabled()) {
    if (refs.videos.length > spec.videos) return '当前模型最多 ' + spec.videos + ' 段参考视频。';
    if (spec.videoTime && secondsOfVideo() > spec.videoTime)
      return '参考视频总时长不能超过 ' + spec.videoTime + ' 秒。';
    if (
      spec.clipControls &&
      refs.videos.some(
        (v) => !Number.isInteger(v.startSeconds) || v.startSeconds < 0 || v.startSeconds >= v.seconds
      )
    )
      return '起点请输入小于对应视频时长的非负整数秒。';
  }
  return '';
}
function modelHelp() {
  const spec = videoSpec();
  const parts = [];
  if (!frameMode) {
    parts.push(
      '最多 ' +
        spec.images +
        ' 张图（共 ' +
        photoBudget() +
        ' MB）、' +
        spec.audios +
        ' 段音频' +
        (spec.audioTime
          ? '（共 ' + spec.audioTime + ' 秒）'
          : spec.secondsPerAudio
            ? '（每段 ' + spec.secondsPerAudio + ' 秒）'
            : '') +
        '。'
    );
  }
  if (clipsEnabled())
    parts.push(
      spec.clipControls
        ? '可按段设置 MP4 起点和音轨要求。'
        : 'MP4 最多 ' + spec.videos + ' 段，合计 ' + spec.videoTime + ' 秒。'
    );
  else if (refs.videos.length) parts.push('已暂存 ' + refs.videos.length + ' 段视频，本次不会发送。');
  else if (spec.pair) parts.push('不支持参考视频。');
  if (spec.pair) parts.push('1080p 最长 10 秒。');
  $('mediaHelp').textContent = parts.join(' ');
  $('frameHelp').textContent =
    (spec.pair ? '此模型必须同时提供首帧与尾帧。' : '可以单独用首帧或尾帧，也可以同时使用。') +
    '自由参考的图片、音频' +
    (spec.framesAlone ? '、视频' : '') +
    '仅暂存。';
  $('swapFrames').hidden = !refs.firstFrame && !refs.lastFrame;
  $('framesFromList').hidden = !videoReferenceImages.length;
  $('useEndpoints').textContent = videoReferenceImages.length > 1 ? '将第一张和最后一张用作首尾帧' : '用作首帧';
}
$('useEndpoints').onclick = () => {
  if ((refs.firstFrame || refs.lastFrame) && !confirm('用参考图片替换当前首尾帧？')) return;
  refs.firstFrame = videoReferenceImages[0];
  refs.lastFrame = videoReferenceImages.length > 1 ? videoReferenceImages.at(-1) : null;
  renderRefs();
  switchRefs(true);
};
$('swapFrames').onclick = () => {
  [refs.firstFrame, refs.lastFrame] = [refs.lastFrame, refs.firstFrame];
  renderRefs();
  updateVideoPhotoControls();
};
function clipOptions(item, preview, index) {
  const row = document.createElement('div'),
    start = document.createElement('input'),
    sound = document.createElement('input');
  row.className = 'clip-options';
  const offset = document.createElement('label'),
    track = document.createElement('label');
  start.type = 'number';
  start.inputMode = 'numeric';
  start.min = 0;
  start.max = Math.ceil(item.seconds) - 1;
  start.step = 1;
  start.value = item.startSeconds;
  start.setAttribute('aria-label', '参考视频 ' + (index + 1) + ' 起点秒数');
  start.oninput = () => {
    item.startSeconds = start.valueAsNumber;
    if (start.validity.valid && Number.isFinite(item.startSeconds)) preview.currentTime = item.startSeconds;
    updateVideoPhotoControls();
  };
  preview.onloadedmetadata = () => {
    if (item.startSeconds > 0 && item.startSeconds < item.seconds) preview.currentTime = item.startSeconds;
  };
  sound.type = 'checkbox';
  sound.checked = item.requireAudio;
  sound.onchange = () => (item.requireAudio = sound.checked);
  offset.append('从', start, '秒开始');
  track.append(sound, '要求有音轨');
  row.append(offset, track);
  return row;
}
function updateEstimate() {
  const spec = videoSpec(),
    seconds = clipsEnabled() ? secondsOfVideo() : 0;
  const res = $('videoResolution').value,
    duration = Number($('videoDuration').value);
  const rate = spec.rates[res];
  const outdated = activeVideo === 'wan-3.0' && Date.now() >= Date.parse('2026-12-30T00:00:00+08:00');
  const price = outdated ? '' : ' · 约 ' + Math.ceil((duration + seconds) * rate).toLocaleString('zh-CN') + ' 积分';
  $('chargeModel').textContent = spec.name + ' · ' + res.toUpperCase() + ' · ' + duration + ' 秒' + price;
  $('costNote').textContent =
    (seconds ? '参考视频按原片 ' + seconds.toFixed(2) + ' 秒一并估算。' : '') +
    (outdated ? '请核对最新单价。' : '按 2026-12-27 公示单价估算，') +
    '以实际扣费为准。';
}
const shots = [];
function shotScript() {
  let time = 0;
  const lines = shots.map((s, i) => {
    const start = time;
    time += s.seconds;
    return (
      '镜头 ' + (i + 1) + '（' + start + '–' + time + ' 秒）' + (s.camera ? s.camera + '，' : '') + s.text.trim()
    );
  });
  const duration = Number($('videoDuration').value);
  const error = !shots.length
    ? ''
    : shots.some((s) => !Number.isInteger(s.seconds) || s.seconds < 1)
      ? '每个镜头至少 1 整秒'
      : shots.some((s) => !s.text.trim())
        ? '请补全镜头描述'
        : time !== duration
          ? '分镜 ' + time + ' 秒 · 需 ' + duration + ' 秒'
          : '';
  return { error, text: lines.join('\n'), time };
}
function updateShots() {
  const { error, text, time } = shotScript();
  $('shotSummary').textContent = error || (shots.length ? shots.length + ' 镜 · ' + time + ' 秒' : '按秒写镜头');
  $('shotSummary').classList.toggle('error', !!error);
  $('resetShots').hidden = !shots.length;
  $('shotPreview').hidden = !text || !!error;
  $('shotPreview').textContent = text;
  $('addShot').disabled = shots.length >= +$('videoDuration').value;
  return error;
}
function renderShots() {
  $('shotList').replaceChildren();
  shots.forEach((shot, i) => {
    const row = document.createElement('div');
    row.className = 'shot-row';
    const time = document.createElement('input'),
      motion = document.createElement('select'),
      desc = document.createElement('textarea');
    const title = '镜头 ' + (i + 1);
    time.type = 'number';
    time.min = 1;
    time.max = 45;
    time.step = 1;
    time.value = shot.seconds;
    time.inputMode = 'numeric';
    time.setAttribute('aria-label', title + ' 时长（秒）');
    time.oninput = () => {
      shot.seconds = time.valueAsNumber;
      updateVideoPhotoControls();
    };
    setChoices(
      motion,
      ['', '固定机位', '缓慢推进', '拉远', '横向跟拍', '向上摇镜', '环绕', '手持跟拍', '航拍俯冲'],
      shot.camera,
      (v) => v || '自定义运镜'
    );
    motion.setAttribute('aria-label', title + ' 运镜');
    motion.onchange = () => {
      shot.camera = motion.value;
      updateVideoPhotoControls();
    };
    desc.rows = 2;
    desc.placeholder = title + ' · 写下主体、动作或对白…';
    desc.value = shot.text;
    desc.setAttribute('aria-label', title + ' 描述');
    desc.oninput = () => {
      shot.text = desc.value;
      updateVideoPhotoControls();
    };
    const remove = createButton('删除', () => {
      shots.splice(i, 1);
      renderShots();
    });
    remove.className = 'text';
    remove.setAttribute('aria-label', '删除' + title);
    row.append(time, '秒', motion, remove, desc);
    $('shotList').append(row);
  });
  updateVideoPhotoControls();
}
$('addShot').onclick = () => {
  shots.push({
    seconds: Math.max(1, Math.min(3, +$('videoDuration').value - shotScript().time || 1)),
    camera: '',
    text: '',
  });
  renderShots();
};
$('resetShots').onclick = () => {
  if (shots.some((s) => s.text.trim()) && !confirm('清空全部分镜？')) return;
  shots.length = 0;
  renderShots();
};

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
      model: activeVideo,
      ...videoOptions(),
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
  }
  selectVideo(
    cfg.rememberSettings !== false && Object.hasOwn(videoCatalog, cfg.model) ? cfg.model : 'wan-3.0',
    cfg.rememberSettings === false ? {} : cfg
  );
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
function renderVideoProgress(progress, message, name) {
  const root = $('videoOutput');
  root.replaceChildren();
  const task = document.createElement('div');
  task.className = 'video-task';
  const head = document.createElement('div');
  head.className = 'video-task-head';
  const label = document.createElement('span');
  label.textContent = name + ' 任务';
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
    ? '图生视频 · 已选 ' + count + '/' + videoSpec().images + ' 张' + (converted ? '（含 JPEG 副本）' : '')
    : videoSelectionFailed
      ? '未成功添加参考图'
      : '未选图 · 可直接写提示词';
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
    name.textContent = index + 1 + ' · ' + item.name;
    wrap.append(img, remove, name);
    if (count > 1 && !readingVideoPhotos) {
      const order = document.createElement('select');
      order.className = 'thumb-order';
      order.setAttribute('aria-label', '调整参考图 ' + (index + 1) + ' 的顺序');
      setChoices(
        order,
        Array.from({ length: count }, (_, i) => i),
        index,
        (i) => '第 ' + (i + 1) + ' 张'
      );
      order.onchange = () => {
        videoReferenceImages.splice(index, 1);
        videoReferenceImages.splice(+order.value, 0, item);
        renderVideoReferenceImages();
      };
      wrap.append(order);
    }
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
      if (videoReferenceImages.length >= videoSpec().images) {
        warnings.push('最多添加 ' + videoSpec().images + ' 张，其余图片未加入。');
        break;
      }
      videoPhotoNotice('正在读取参考图 ' + (index + 1) + ' / ' + files.length + '…');
      const used = videoReferenceImages.reduce((sum, item) => sum + item.size, 0);
      try {
        const { name, dataUrl, size, converted } = await preparePhoto(
          file,
          Math.floor(
            (photoBudget() * 1024 * 1024 - used) /
              Math.min(files.length - index, videoSpec().images - videoReferenceImages.length)
          )
        );
        videoReferenceImages.push({ name, dataUrl, size, converted });
        videoSelectionFailed = false;
        if (index === 0 || (index + 1) % 10 === 0) renderVideoReferenceImages();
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
  for (const btn of $('videoModels').children) btn.disabled = locked;
  modelHelp();
  const conflict = referenceConflict();
  $('mediaConflict').textContent = conflict;
  $('mediaConflict').hidden = !conflict;
  const shotError = updateShots();
  $('refMix').disabled = $('refFrames').disabled = locked;
  $('videoImageClearBtn').hidden = !count && !videoSelectionFailed;
  $('videoImageClearBtn').textContent = count ? '清空图片' : '改用文生视频';
  const failed = !frameMode && videoSelectionFailed;
  const incomplete =
    frameMode && (videoSpec().pair ? !refs.firstFrame || !refs.lastFrame : !refs.firstFrame && !refs.lastFrame);
  $('videoGenerateBtn').disabled = locked || failed || incomplete || !!mediaError || !!conflict || !!shotError;
  const type = frameMode
    ? '首尾帧'
    : count
      ? count + ' 张参考图'
      : (clipsEnabled() && refs.videos.length) || refs.audios.length
        ? '多媒体参考'
        : '文生视频';
  $('videoGenerateBtn').textContent = videoBusy
    ? '正在生成视频…'
    : locked
      ? '正在读取素材…'
      : shotError
        ? shotError
        : mediaError || conflict
          ? '请先确认素材'
          : failed
            ? '请重新选图或改用文生视频'
            : incomplete
              ? videoSpec().pair
                ? '请同时添加首帧和尾帧'
                : '请添加首帧或尾帧'
              : '生成视频 · ' + type;
  updateEstimate();
}
function switchRefs(frames) {
  if (videoBusy || readingMedia || readingVideoPhotos) return;
  frameMode = frames;
  $('mixPanel').hidden = frames;
  $('framesPanel').hidden = !frames;
  $('refMix').setAttribute('aria-pressed', String(!frames));
  $('refFrames').setAttribute('aria-pressed', String(frames));
  $('clipPanel').hidden = !clipsEnabled();
  if ($('clipPanel').hidden)
    $('clips')
      .querySelectorAll('video')
      .forEach((v) => v.pause());
  if (frames)
    $('sounds')
      .querySelectorAll('audio')
      .forEach((a) => a.pause());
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
      if (kind === 'videos' && videoSpec().clipControls) wrap.append(clipOptions(item, preview, i));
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
          const spec = videoSpec();
          if (refs[kind].length >= spec[kind])
            throw Error('此模型最多接收 ' + spec[kind] + ' 段' + (kind === 'videos' ? '视频' : '音频') + '。');
          const used = [...refs.videos, ...refs.audios].reduce((n, x) => n + x.size, 0);
          if (used + file.size > 64 * 1024 * 1024)
            throw Error('为避免浏览器内存不足，音视频总大小请控制在 64 MB 内。');
          const seconds = await mediaDuration(file, kind);
          if (kind === 'audios' && spec.secondsPerAudio && seconds > spec.secondsPerAudio)
            throw Error('每段音频不能超过 ' + spec.secondsPerAudio + ' 秒。');
          if (
            kind === 'audios' &&
            spec.audioTime &&
            refs.audios.reduce((n, x) => n + x.seconds, seconds) > spec.audioTime
          )
            throw Error('音频总时长不能超过 ' + spec.audioTime + ' 秒。');
          if (kind === 'videos' && spec.videoTime && seconds + secondsOfVideo() > spec.videoTime)
            throw Error('参考视频总时长不能超过 ' + spec.videoTime + ' 秒。');
          refs[kind].push({
            startSeconds: 0,
            requireAudio: false,
            name: file.name,
            size: file.size,
            seconds,
            dataUrl: await fileToDataUrl(file),
          });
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
  if (videoReferenceImages.length >= videoSpec().images)
    return notify('已选 ' + videoSpec().images + ' 张，请先移除部分参考图。');
  const size = src.startsWith('data:') ? Math.ceil(src.split(',')[1].length * 0.75) : 0;
  if (size + videoReferenceImages.reduce((n, x) => n + x.size, 0) > photoBudget() * 1024 * 1024)
    return notify('参考图合计超过 ' + photoBudget() + ' MB，请先压缩。');
  if (!videoReferenceImages.some((x) => x.dataUrl === src))
    videoReferenceImages.push({ name: '生成图片', dataUrl: src, size });
  videoSelectionFailed = false;
  videoPhotoNotice('');
  switchRefs(false);
  renderVideoReferenceImages();
  setWorkspace('video');
}
function videoPayload() {
  const spec = videoSpec(),
    story = shotScript();
  const conflict = referenceConflict() || story.error || mediaError;
  if (conflict) throw Error(conflict);
  const payload = {
    model: activeVideo,
    prompt: [$('videoPrompt').value.trim(), story.text].filter(Boolean).join('\n\n'),
    aspectRatio: $('videoAspect').value,
    resolution: $('videoResolution').value,
    duration: Number($('videoDuration').value),
    replyType: 'async',
  };
  if (!payload.prompt) throw Error('请先填写视频提示词。');
  if (
    !Number.isInteger(payload.duration) ||
    payload.duration < spec.min ||
    payload.duration > durationLimit() ||
    !spec.ratios.includes(payload.aspectRatio) ||
    !spec.resolutions.includes(payload.resolution)
  )
    throw Error('请确认比例、分辨率与时长。');
  if (frameMode) {
    if (spec.pair && (!refs.firstFrame || !refs.lastFrame)) throw Error('请同时提供首尾两帧。');
    if (!refs.firstFrame && !refs.lastFrame) throw Error('请选择首帧或尾帧。');
    if (refs.firstFrame) payload.firstFrame = refs.firstFrame.dataUrl;
    if (refs.lastFrame) payload.lastFrame = refs.lastFrame.dataUrl;
  } else {
    if (videoReferenceImages.length) payload.images = videoReferenceImages.map((i) => i.dataUrl);
    if (refs.audios.length) payload.audios = refs.audios.map((i) => i.dataUrl);
  }
  if (clipsEnabled() && refs.videos.length)
    payload.videos = refs.videos.map((i) =>
      spec.clipControls
        ? { url: i.dataUrl, startSeconds: i.startSeconds, requireAudio: String(i.requireAudio) }
        : { url: i.dataUrl }
    );
  if (spec.pair) payload.promptSkill = $('promptSkill').checked;
  if (spec.wan) {
    payload.audio = $('generateAudio').checked;
    payload.referenceTaskType = 'auto';
  }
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
  const name = videoCatalog[t.model]?.name || 'Wan 3.0';
  let background = false;
  const release = () => {
    clearInterval(timer);
    $('backgroundVideo').hidden = true;
    $('backgroundVideo').onclick = null;
    videoBusy = false;
    updateVideoPhotoControls();
    renderJobs();
  };
  const start = Date.now();
  const timer = setInterval(
    () => ($('videoTime').textContent = '已等待 ' + formatElapsed(Date.now() - start)),
    300
  );
  $('backgroundVideo').onclick = () => {
    if (!t.id || !runningJobs.has(t.id)) return;
    background = true;
    release();
    $('videoTime').textContent = '';
    $('videoOutput').textContent = name + ' 正在后台生成，可以切换模型继续创作。';
    videoStatus('在生成任务中查看进度。每次点击生成会单独计费。');
  };
  videoStatus(payload ? '正在提交视频…' : '正在查询原任务…');
  renderVideoProgress(null, '正在连接 Grsai…', name);
  $('videoOutput').scrollIntoView({ block: 'nearest' });
  try {
    const urls = await trackJob(
      t,
      connection,
      (progress, label) => {
        if (background) {
          renderJobs();
          return;
        }
        $('backgroundVideo').hidden = !t.id;
        renderVideoProgress(progress, label, name);
        videoStatus(label + (progress == null ? '' : ' ' + progress + '%') + ' · 可从生成任务继续查询');
      },
      payload
    );
    if (background) {
      notify(name + ' 已生成，请在「生成任务」中预览。');
      return;
    }
    showVideoResult(urls[0]);
    videoStatus(
      name +
        ' 已生成' +
        (Number.isFinite(t.usage?.credits) ? ' · ' + t.usage.credits + ' 积分' : '') +
        '，请及时下载。'
    );
  } catch (e) {
    if (background) {
      notify(name + ' · ' + e.message);
      return;
    }
    videoStatus(e.message);
    $('videoOutput').textContent = e.message;
  } finally {
    if (!background) {
      release();
      $('videoTime').textContent = t.elapsed
        ? '耗时 ' + formatElapsed(t.elapsed)
        : '本次等待 ' + formatElapsed(Date.now() - start);
    }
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
    if (
      refs.videos.length &&
      !clipsEnabled() &&
      !confirm('当前模型或模式不接收参考视频。继续生成将不上传已选的 ' + refs.videos.length + ' 段视频，确认继续？')
    )
      return;
    saveVideoSettings();
    await runVideoTask(
      {
        kind: 'video',
        model: payload.model,
        aspectRatio: payload.aspectRatio,
        seed: payload.seed,
        audio: payload.audio,
        promptSkill: payload.promptSkill,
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
  'generateAudio',
  'promptSkill',
  'videoResolution',
  'videoDuration',
  'videoRememberKey',
  'videoRememberSettings',
  'videoApiKey',
  'videoSource',
]) {
  $(id).onchange = () => {
    if (id === 'videoResolution') setDurations($('videoDuration').value);
    syncVideoUI();
    saveVideoSettings();
    updateVideoPhotoControls();
  };
}
setupVideoModels();
restoreVideoSettings();
renderVideoReferenceImages();
renderJobs();

function reuseVideoTask(task) {
  if (videoBusy || readingMedia || readingVideoPhotos) return notify('请先结束素材处理或转入后台。');
  if (
    ($('videoPrompt').value || shots.length) &&
    !confirm('用任务参数和提示词覆盖当前分镜及文字草稿？参考素材会保留。')
  )
    return;
  $('tasks').close();
  setWorkspace('video');
  shots.length = 0;
  renderShots();
  selectVideo(task.model || 'wan-3.0', task);
  $('videoSeed').value = Number.isSafeInteger(task.seed) ? task.seed : '';
  $('videoPrompt').value = task.prompt || '';
  saveVideoSettings();
  videoStatus('已填入提示词和参数，提交前请检查素材。');
  $('videoPrompt').scrollIntoView({ block: 'center' });
}
