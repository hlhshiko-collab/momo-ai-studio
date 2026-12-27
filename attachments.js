// Attachment drafts are scoped to a chat and never enter the stored message text.
const AttachmentLimits = { count: 8, single: 32, total: 64, binary: 24, text: 4, characters: 120000, chunk: 60000 };
const officeMime = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};
const fileMedia = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
};
const fileNotices = new Map();
const useResponses = () =>
  providerId() === 'grsai' &&
  $('apiMode').value === 'chat' &&
  /^gpt-(?!image)/i.test(selectedModel()) &&
  $('responseAPI').value === 'responses';
function attachmentAlert(text = '') {
  if (text) fileNotices.set(activeSessionId, text);
  else fileNotices.delete(activeSessionId);
  $('fileWarning').hidden = !text;
  $('fileWarningText').textContent = text;
}
function asTextParts(name, size, sections, format) {
  const chunks = [];
  const limit = AttachmentLimits.chunk;
  for (const { label, text } of sections) {
    let start = 0,
      n = 0;
    while (start < text.length) {
      let end = Math.min(start + limit, text.length);
      if (end < text.length) {
        const cut = text.lastIndexOf('\n', end - 1);
        if (cut > start + limit / 2) end = cut + 1;
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      }
      const title = label + (text.length > limit ? ' · 第 ' + ++n + ' 段' : '');
      chunks.push({ label: title, text: text.slice(start, end) });
      start = end;
    }
  }
  if (!chunks.length) throw Error('没有读到可用文字。');
  const full = chunks.map((c) => (chunks.length > 1 ? '【' + c.label + '】\n' + c.text : c.text)).join('\n\n');
  const all = full.length <= AttachmentLimits.characters;
  return {
    name,
    size,
    format,
    kind: 'text',
    chunks,
    all: all ? full : null,
    choice: all ? 'all' : '',
    text: all ? full : '',
  };
}
function decodeDocument(bytes) {
  const enc =
    bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
  let content;
  try {
    content = new TextDecoder(enc, { fatal: true }).decode(bytes);
  } catch {
    content = new TextDecoder('gb18030').decode(bytes);
  }
  if (!content.trim() || content.includes('\0')) throw Error('无法读取为文本，请另存为 UTF-8。');
  return content;
}
async function readAttachment(file, others) {
  const M = 1024 * 1024,
    limits = AttachmentLimits;
  const { name, size } = file;
  if (!size) throw Error('文件为空，云端文件请先下载到本机。');
  if (size > limits.single * M) throw Error('单个文件最多 ' + limits.single + ' MB，请拆分或压缩。');
  if (others.reduce((n, f) => n + f.size, size) > limits.total * M)
    throw Error('附件合计最多 ' + limits.total + ' MB，请分批选择。');
  let ext = fileExt(name);
  if (
    !Object.hasOwn(officeMime, ext) &&
    !Object.hasOwn(fileMedia, ext) &&
    !TEXT_FILE_EXTS.has(ext) &&
    !['tsv', 'pdf'].includes(ext)
  ) {
    ext =
      Object.entries({ ...officeMime, ...fileMedia, pdf: 'application/pdf' }).find(
        ([, v]) => v === file.type
      )?.[0] || ext;
  }
  if (['docx', 'xlsx', 'pptx'].includes(ext)) {
    try {
      return asTextParts(name, size, await Office.read(file, ext), ext);
    } catch (e) {
      if (e instanceof TypeError || e instanceof RangeError)
        throw Error('文档无法解码，请用 Office 或 WPS 另存为新版文档。');
      throw e;
    }
  }
  const legacy = ['doc', 'xls', 'ppt'].includes(ext);
  const media = Object.hasOwn(fileMedia, ext);
  if (legacy || media || ext === 'pdf') {
    if (others.reduce((n, f) => n + (f.kind === 'text' ? 0 : f.size), size) > limits.binary * M)
      throw Error('PDF、旧版 Office 和音视频原文件合计最多 ' + limits.binary + ' MB，请拆分。');
    const mimeType = media ? fileMedia[ext] : legacy ? officeMime[ext] : 'application/pdf';
    const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
    if (ext === 'pdf' && !head.includes('%PDF-')) throw Error('未读到 PDF 标识，请检查是否损坏。');
    if (legacy && head.startsWith('PK')) throw Error('可能是新版文档，请用 Office 另存为 .' + ext + 'x 后上传。');
    const url = await fileToDataUrl(file.slice(0, size, mimeType));
    return {
      kind: legacy ? 'legacy' : media ? 'media' : 'pdf',
      name,
      size,
      mimeType,
      format: ext,
      base64: url.split(',')[1],
    };
  }
  if (
    TEXT_FILE_EXTS.has(ext) ||
    file.type.startsWith('text/') ||
    ['tsv', 'srt', 'vtt', 'jsonl', 'tex', 'markdown'].includes(ext)
  ) {
    if (size > limits.text * M) throw Error('文本或代码单个最多 ' + limits.text + ' MB，建议按章节拆分。');
    return asTextParts(
      name,
      size,
      [{ label: '正文', text: decodeDocument(new Uint8Array(await file.arrayBuffer())) }],
      ext
    );
  }
  if (['wps', 'et', 'dps', 'odt', 'ods', 'odp', 'rtf'].includes(ext))
    throw Error('请用 WPS 另存为 DOCX、XLSX、PPTX 或 PDF。');
  if (file.type.startsWith('image/')) throw Error('请选择输入框里的「图片」添加照片。');
  throw Error('暂不支持此格式，可用 DOCX、XLSX、PPTX、PDF、文本或短音视频。');
}
function attachmentProblem(files) {
  if (files.some((f) => f.kind === 'text' && !f.text)) return '文件太长，请点文件名选择这次要发送的一段。';
  if (files.reduce((n, f) => n + (f.text?.length || 0), 0) > AttachmentLimits.characters)
    return '合计文字超过 12 万字符，请点文件名选取部分内容，或分次发送。';
  if (files.some((f) => f.kind === 'legacy') && !useResponses())
    return '旧版 DOC、XLS、PPT 请另存为 DOCX、XLSX、PPTX，或使用 Grsai 的 GPT 模型，在「模型」中选 Responses 尝试发送原件。';
  if (files.some((f) => f.kind === 'media') && !isGeminiChat()) return '短音视频需要 Gemini 原生文字模型。';
  if (files.some((f) => f.kind === 'pdf') && !isGeminiChat() && !useResponses())
    return 'PDF 需要 Gemini 原生文字模型或 Grsai GPT 的 Responses 接口。';
  if (files.length && imageMode()) return '文档提问请选择文字模型。';
  return '';
}
function attachmentSummary() {
  const box = $('fileSummary');
  if (!box) return;
  const files = state.pendingFiles,
    err = attachmentProblem(files);
  const chars = files.reduce((n, f) => n + (f.text?.length || 0), 0);
  box.classList.toggle('error', !!err);
  box.textContent =
    err ||
    [
      chars ? '发送 ' + chars.toLocaleString('zh-CN') + ' 字符 · 点文件名预览或选段' : '',
      files.some((f) => f.kind !== 'text') ? '含原件 · ' + (useResponses() ? 'GPT Responses' : 'Gemini 原生') : '',
    ]
      .filter(Boolean)
      .join('　');
}
function previewAttachment(file) {
  const dialog = $('filePreview'),
    choice = $('fileScope');
  $('previewName').textContent = file.name;
  const items = file.chunks;
  let current = file.choice || '0';
  choice.replaceChildren();
  if (file.all !== null) choice.add(new Option('全部内容 · ' + file.all.length + ' 字符', 'all'));
  if (items.length > 1)
    items.forEach((part, i) => choice.add(new Option(part.label + ' · ' + part.text.length + ' 字符', String(i))));
  choice.parentElement.hidden = items.length === 1;
  choice.value = current;
  const read = () => (current === 'all' ? file.all : items[Number(current)].text);
  const selectedText = () => (current === 'all' ? file.all : '【' + items[Number(current)].label + '】\n' + read());
  function refresh() {
    current = choice.value;
    const text = read();
    $('previewText').textContent = text;
    const grid = $('previewSheet');
    grid.replaceChildren();
    grid.hidden = true;
    if (file.format === 'xlsx' && text.length <= 18000) {
      const lines = text.split('\n');
      let count = 0;
      for (const line of lines) count += line.split('\t').length;
      if (count <= 1400) {
        const table = document.createElement('table');
        for (const line of lines) {
          const row = table.insertRow();
          if (line.startsWith('【') && line.endsWith('】')) row.className = 'sheet-label';
          for (const value of line.split('\t')) row.insertCell().textContent = value;
        }
        grid.append(table);
        grid.hidden = false;
        grid.scrollTop = grid.scrollLeft = 0;
      }
    }
    $('previewText').hidden = !grid.hidden;
    $('previewText').scrollTop = 0;
    $('previewHint').textContent =
      (file.all === null ? '全文超过 12 万字符，请分次选择。' : '') +
      (['docx', 'xlsx', 'pptx'].includes(file.format)
        ? '只发送提取的文字和表格内容，图片、格式和批注不随文发送。'
        : '只发送选中的文字。') +
      (file.format === 'xlsx' ? '未计算的公式保留为文本。' : '') +
      '当前 ' +
      selectedText().length.toLocaleString('zh-CN') +
      ' 字符。';
  }
  choice.onchange = refresh;
  $('confirmFileScope').onclick = () => {
    file.choice = current;
    file.text = selectedText();
    dialog.close();
    renderPendingImages();
    $('sendWarning').hidden = true;
  };
  refresh();
  dialog.showModal();
}
async function pickDocuments() {
  const files = Array.from($('documentFiles').files || []);
  $('documentFiles').value = '';
  if (requestInProgress || readingPhotos || !files.length) return;
  const target = activeSessionId,
    errors = [];
  readingPhotos = true;
  $('sendBtn').disabled = $('attachBtn').disabled = $('fileBtn').disabled = true;
  $('attachPreview').inert = true;
  attachmentAlert();
  const progress = $('fileProgress');
  progress.hidden = false;
  let firstLong = null;
  try {
    for (const [i, file] of files.entries()) {
      if (target !== activeSessionId) return;
      if (state.pendingFiles.length >= AttachmentLimits.count) {
        errors.push('每次最多 ' + AttachmentLimits.count + ' 个文件，剩余 ' + (files.length - i) + ' 个未加入。');
        break;
      }
      progress.textContent = '读取 ' + (i + 1) + ' / ' + files.length + ' · ' + file.name;
      try {
        const item = await readAttachment(file, state.pendingFiles);
        if (target !== activeSessionId) return;
        state.pendingFiles.push(item);
        if (!firstLong && item.kind === 'text' && !item.text) firstLong = item;
      } catch (e) {
        errors.push(file.name + ' · ' + (e.message || '读取失败，请重新选择。'));
      }
    }
    if (target !== activeSessionId) return;
    if (
      $('apiMode').value === 'chat' &&
      state.pendingFiles.some((f) => f.kind === 'media' || (f.kind === 'pdf' && !useResponses()))
    ) {
      $('apiMode').value = 'v1beta';
      $('apiMode').dispatchEvent(new Event('change', { bubbles: true }));
      status('已切换至 Gemini 原生，请确认模型后发送附件。');
    }
    renderPendingImages();
    attachmentAlert(errors.join('\n'));
    if (firstLong && !document.querySelector('dialog[open]')) previewAttachment(firstLong);
  } finally {
    progress.hidden = true;
    progress.textContent = '';
    readingPhotos = false;
    $('sendBtn').disabled = $('attachBtn').disabled = $('fileBtn').disabled = requestInProgress;
    $('attachPreview').inert = requestInProgress;
  }
}
// Deliberately excluded from session profiles, settings exports and saved drafts.
let directTarget = '';
function refreshFileOptions() {
  const enabled = useResponses();
  const next = enabled ? JSON.stringify([activeSessionId, grsaiOrigin(), selectedModel()]) : '';
  if (!enabled || directTarget !== next) $('directFiles').checked = false;
  directTarget = next;
  $('directOption').hidden = !enabled;
  $('fileModeHint').hidden = !$('directFiles').checked;
  attachmentSummary();
}
