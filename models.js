// Grsai public API, December 2026. Schema fields stay separate from price estimates.
const cinemaRatios = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
const wanBase = {
  wan: true,
  min: 2,
  ratios: [...cinemaRatios, 'adaptive'],
  resolutions: ['720p', '480p', '1080p'],
};
const videoCatalog = {
  'wan-3.0': {
    ...wanBase,
    name: 'Wan 3.0',
    use: '多素材 · 音画',
    tip: '适合把照片做成带环境声的视频。可以用首尾帧确定构图，再加 MP4 参考运动。需要无声素材时，关闭「生成声音」。',
    max: 30,
    images: 10,
    audios: 5,
    secondsPerAudio: 15,
    videos: 5,
    videoTime: 15,
    rates: { '480p': 2700, '720p': 5400, '1080p': 10800 },
  },
  happywan: {
    ...wanBase,
    name: 'HappyWan',
    use: '长片段 · 50 图',
    tip: '适合多场景叙事。先排好参考图顺序，再在分镜中写清每一段用哪张图。切换首尾帧后只提交帧图。',
    max: 45,
    images: 50,
    audios: 10,
    audioTime: 45,
    videos: 10,
    videoTime: 45,
    framesAlone: true,
    rates: { '480p': 5100, '720p': 10200, '1080p': 20400 },
  },
  'minimax-h3': {
    name: 'MiniMax H3',
    use: '短片 · 提示优化',
    tip: '适合先用 480p 试镜。可以添加图片和参考音频。分镜写得很精确时，可关闭提示词优化。',
    min: 1,
    max: 15,
    images: 9,
    audios: 3,
    videos: 0,
    pair: true,
    ratios: ['landscape', 'portrait'],
    resolutions: ['768p', '480p', '1080p'],
    rates: { '480p': 1000, '768p': 1400, '1080p': 3000 },
  },
  'agnes-video-2.5': {
    name: 'Agnes 2.5',
    use: '2K · 指定起点',
    tip: '适合参考现有视频的局部动作。在每段 MP4 下指定读取起点，需要参考原声时可要求音轨。2K 适合成片。',
    min: 4,
    max: 12,
    images: 5,
    audios: 3,
    clipControls: true,
    ratios: cinemaRatios,
    resolutions: ['720p', '1080p', '2k'],
    rates: { '720p': 2000, '1080p': 3400, '2k': 4600 },
  },
};
function setChoices(el, values, preferred, describe = (s) => s) {
  if (el.options.length !== values.length || values.some((val, i) => el.options[i].value !== String(val)))
    el.replaceChildren(...values.map((val) => new Option(describe(val), val)));
  el.value = values.includes(preferred) ? preferred : values[0];
}
function isVideoId(id) {
  return /^(?:models\/)?(?:wan-|veo|happywan|agnes-video|minimax-h3)/i.test(id);
}

// The live list represents a particular key. Offer documented IDs separately, never as
// an automatic replacement if a provider did not return a model for the current key.
const imageIDs = [
  'nano-banana-3',
  'nano-banana-2.1',
  'nano-banana-2',
  'nano-banana-pro',
  'nano-banana-2-cl',
  'nano-banana-2-2k-cl',
  'nano-banana-2-4k-cl',
  'nano-banana-pro-cl',
  'nano-banana-pro-vip',
  'nano-banana-pro-4k-vip',
  'gpt-image-2.6',
  'gpt-image-2.6-flare',
  'gpt-image-2.6-sunburst',
  'gpt-image-2.5',
  'gpt-image-2.5-flare',
  'gpt-image-2.5-sunburst',
  'gpt-image-2',
  'gpt-image-2-vip',
];
const gptPixels = {
  '1:1': ['1024x1024', '2048x2048', '2880x2880'],
  '16:9': ['1280x720', '2048x1152', '3840x2160'],
  '9:16': ['720x1280', '1152x2048', '2160x3840'],
  '4:3': ['1152x864', '2304x1728', '3264x2448'],
  '3:4': ['864x1152', '1728x2304', '2448x3264'],
  '3:2': ['1536x1024', '2048x1360', '3504x2336'],
  '2:3': ['1024x1536', '1360x2048', '2336x3504'],
  '5:4': ['1120x896', '2240x1792', '3200x2560'],
  '4:5': ['896x1120', '1792x2240', '2560x3200'],
  '21:9': ['1456x624', '2912x1248', '3840x1648'],
  '9:21': ['624x1456', '1248x2912', '1648x3840'],
  '2:1': ['1536x768', '3072x1536', '3840x1920'],
  '1:2': ['768x1536', '1536x3072', '1920x3840'],
  '1:3': ['688x2048', '1280x3840'],
  '3:1': ['2048x688', '3840x1280'],
};
const normalSizes = ['1K', '2K', '4K'];
const standardRatios = ['3:4', '1:1', '4:3', '9:16', '16:9'];
const bananaRatios = [...standardRatios, 'auto', '3:2', '2:3', '5:4', '4:5', '21:9'];
const nanoPrompts = {
  transparent: '请使用原生透明背景，保留主体边缘与半透明细节，输出带有真实 Alpha 通道的透明图片，不绘制棋盘格。',
  layers:
    '请把原图按独立图层拆分，分别输出主体、前景与补全后的背景，保留各部分原始位置、比例和画布大小，主体与前景使用透明背景。每个图层单独输出一张图，不要拼成一张。',
};
function imageSpec(model, ratio) {
  const id = model.toLowerCase().replace(/^models\//, '');
  const nano = /^nano[-_]?banana/.test(id);
  const pixels = imageIDs.includes(id) && /^gpt-image-/.test(id) && /-(vip|sunburst|flare)$/.test(id);
  const gpt = imageIDs.includes(id) && /^gpt-image-/.test(id);
  const nano3 = id === 'nano-banana-3';
  const sizes = nano
    ? /-4k-/.test(id)
      ? ['4K']
      : /-2k-/.test(id)
        ? ['2K']
        : /-cl$/.test(id)
          ? ['1K']
          : /-pro-vip$/.test(id)
            ? ['1K', '2K']
            : normalSizes
    : pixels
      ? normalSizes.slice(0, gptPixels[ratio]?.length || 3)
      : ['1K'];
  const ratios = nano
    ? /^nano-banana-(2|2\.1|3)$/.test(id)
      ? [...bananaRatios, '1:4', '4:1', '1:8', '8:1']
      : bananaRatios
    : pixels
      ? Object.keys(gptPixels)
      : gpt
        ? ['auto', ...Object.keys(gptPixels).slice(0, 13)]
        : ['1:1'];
  const formats =
    id === 'gpt-image-2.6' ? ['png', 'gif', 'svg'] : id.startsWith('gpt-image-2.6-') ? ['png', 'gif'] : ['png'];
  const qualities = pixels
    ? ['auto', 'low', 'medium', 'high', ...(/-vip$/.test(id) ? [] : ['xhigh', 'max'])]
    : ['auto'];
  return { id, nano, nano3, gpt, pixels, sizes, ratios, formats, qualities };
}
function addCatalogChoices(mode) {
  if (providerId() !== 'grsai' || mode !== 'images') return;
  const list = $('modelSelect'),
    ids = new Set(Array.from(list.options, (o) => o.value));
  const group = document.createElement('optgroup');
  group.label = '官方目录 · 当前 Key 权限待确认';
  for (const id of imageIDs) if (!ids.has(id)) group.append(new Option(id, id));
  if (group.children.length) list.append(group);
}
function syncCreator() {
  const model = selectedModel(),
    grsai = providerId() === 'grsai',
    mode = $('apiMode').value;
  const image = grsai && mode === 'images',
    spec = imageSpec(model, $('aspectRatio').value);
  $('responseField').hidden = !(grsai && mode === 'chat' && /^gpt-(?!image)/i.test(model));
  refreshFileOptions();
  $('contextField').hidden = imageMode();
  $('advancedImage').hidden = !image || !(spec.nano3 || spec.gpt);
  $('imageBar').classList.toggle('has-tools', !$('advancedImage').hidden);
  const key = [activeSessionId, providerId(), mode, model].join('|');
  if ($('renderSettings').dataset.target !== key) {
    $('renderSettings').dataset.target = key;
    $('renderBackground').value = 'default';
    $('nanoAction').value = 'normal';
    $('renderQuality').value = 'auto';
    $('renderFormat').value = 'png';
    $('usePixels').checked = false;
  }
  if (grsai && mode === 'chat' && /^gpt-(?!image)/i.test(model))
    $('modeHint').textContent = '可写分镜和提示词，支持视觉的渠道还能分析图片。可在下方切换 Responses 接口。';
  if (grsai && mode === 'chat' && /^gemini/i.test(model))
    $('modeHint').textContent = '可以提问、看图。分析 PDF 或短音视频请切换至 Gemini 原生。';
  if (!image && !imageMode()) return;
  const label = $('aspectRatio').value,
    lastSize = $('imageSize').value;
  const ratios = image ? spec.ratios : standardRatios;
  setChoices($('aspectRatio'), ratios, label, (r) => (r === 'auto' ? '自动' : r));
  const sizes = image ? imageSpec(model, $('aspectRatio').value).sizes : ['', ...normalSizes];
  setChoices($('imageSize'), sizes, lastSize, (s) => s || '默认');
  if (!image) return;
  $('renderModel').textContent = model;
  $('renderQuality').parentElement.hidden = spec.qualities.length === 1;
  $('renderFormat').parentElement.hidden = spec.formats.length === 1;
  $('renderBackground').parentElement.hidden = !spec.gpt;
  $('pixelControls').hidden = !spec.pixels;
  $('nanoAction').parentElement.hidden = !spec.nano3;
  setChoices(
    $('renderQuality'),
    spec.qualities,
    $('renderQuality').value,
    (v) => ({ auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' })[v]
  );
  setChoices($('renderFormat'), spec.formats, $('renderFormat').value, (v) => v.toUpperCase());
  $('renderHelp').textContent = spec.nano3
    ? '透明和拆层会在你的提示词后追加要求。拆层需附原图，按实际返回的图片分别下载。'
    : spec.pixels
      ? '比例和尺寸将换算为像素。可指定画布宽高，高规格可能消耗更多积分。'
      : spec.formats.length > 1
        ? 'PNG 适合普通图片，GIF 适合动图，SVG 适合图标和简单线稿。请在提示词中写清动画或图形要求。'
        : '此模型按 1K 出图，支持通过参考图修改。';
  updateRenderHint();
}
function updateRenderHint() {
  const ratio = $('aspectRatio').value,
    size = $('imageSize').value;
  const spec = imageSpec(selectedModel(), ratio);
  const custom = spec.pixels && $('usePixels').checked;
  $('customSize').hidden = !custom;
  const px = custom
    ? $('pixelWidth').value + 'x' + $('pixelHeight').value
    : gptPixels[ratio]?.[normalSizes.indexOf(size)];
  $('pixelText').textContent = spec.pixels ? '当前输出 ' + (px || '').replace('x', ' × ') + ' px' : '';
  const effects = [];
  if (spec.nano3 && $('nanoAction').value !== 'normal')
    effects.push($('nanoAction').selectedOptions[0].textContent);
  if (spec.gpt) {
    if (custom) effects.push(px);
    if ($('renderQuality').value !== 'auto') effects.push($('renderQuality').value);
    if ($('renderBackground').value === 'transparent') effects.push('透明');
    if ($('renderFormat').value !== 'png') effects.push($('renderFormat').value.toUpperCase());
  }
  $('advancedImage').textContent = effects.length
    ? '参数 · ' + effects.join(' / ')
    : spec.nano3
      ? '透明 / 拆层'
      : '更多参数';
  $('advancedImage').classList.toggle('customized', !!effects.length);
  $('imageBar').classList.toggle('custom', custom && !$('advancedImage').hidden);
}
function grsaiImageOptions(model, images) {
  const ratio = $('aspectRatio').value,
    size = $('imageSize').value;
  const spec = imageSpec(model, ratio);
  if (spec.nano) {
    if (!spec.ratios.includes(ratio) || !spec.sizes.includes(size)) throw Error('请检查图片比例与尺寸。');
    if (spec.nano3 && $('nanoAction').value === 'layers' && !images.length)
      throw Error('图层拆分需要原图，请先添加参考图片。');
    return { aspectRatio: ratio, imageSize: size };
  }
  if (!spec.gpt) return { aspectRatio: '1024x1024', quality: 'auto' };
  const custom = spec.pixels && $('usePixels').checked;
  if (!custom && (!spec.ratios.includes(ratio) || !spec.sizes.includes(size)))
    throw Error('请检查图片比例与尺寸。');
  const opts = {
    aspectRatio: spec.pixels ? gptPixels[ratio]?.[normalSizes.indexOf(size)] : ratio,
    quality: $('renderQuality').value,
  };
  if (custom) {
    const w = $('pixelWidth').valueAsNumber,
      h = $('pixelHeight').valueAsNumber;
    if (
      ![w, h].every((x) => Number.isInteger(x) && x > 0 && x <= 3840 && x % 16 === 0) ||
      Math.max(w, h) > 3 * Math.min(w, h) ||
      w * h < 655360 ||
      w * h > 8294400
    )
      throw Error(
        '请在「参数」中修改画布。宽高应为 16 的倍数，最长边 3840，长短边比不超过 3，总像素 655,360 至 8,294,400。'
      );
    opts.aspectRatio = w + 'x' + h;
  }
  if ($('renderBackground').value === 'transparent') opts.background = 'transparent';
  if (spec.formats.length > 1) opts.outputFormat = $('renderFormat').value;
  if (!spec.qualities.includes(opts.quality) || !spec.formats.includes(opts.outputFormat || 'png'))
    throw Error('请重新选择图片参数。');
  return opts;
}
function responseText(data) {
  if (data?.error || ['incomplete', 'failed'].includes(data?.status))
    throw Error(data.error?.message || data?.incomplete_details?.reason || '回答未完成');
  return (
    data?.output_text ||
    (data?.output || [])
      .flatMap((x) => x.content || [])
      .map((i) => i.text || i.refusal || '')
      .join('')
  );
}
function asResponsesInput(outgoing, model) {
  const input = outgoing
    .filter((m) => m.role !== 'system')
    .map(({ role, content }) => ({
      role,
      content: Array.isArray(content)
        ? content.map((p) =>
            p.type === 'input_file'
              ? p
              : p.type === 'image_url'
                ? { type: 'input_image', image_url: p.image_url.url }
                : { type: 'input_text', text: p.text }
          )
        : content,
    }));
  return {
    model,
    input,
    store: false,
    stream: true,
    instructions: outgoing.find((m) => m.role === 'system')?.content,
  };
}
function chatContextItems() {
  const cap = Number($('historyDepth').value || 100);
  return cap > 0 ? state.messages.slice(-Math.min(100, cap)) : [];
}
