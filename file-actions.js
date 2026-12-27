// A local export is built only from the rendered reply. Downloading an API file
// requires an actual structured citation and a click on that file in this tab.
function safeStem(value) {
  return (
    Array.from(
      String(value)
        .replace(/[\x00-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/g, ' ')
        .trim()
        .replace(/^[ .]+|[ .]+$/g, '')
    )
      .slice(0, 72)
      .join('') || 'AI Studio'
  );
}
function downloadReplyBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function collectFileRefs(map, event) {
  function take(ref) {
    if (ref?.type !== 'container_file_citation' || map.size >= 12) return;
    const { container_id: container, file_id: file, filename } = ref;
    const valid = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,180}$/.test(id);
    if (!valid(container) || !valid(file) || typeof filename !== 'string') return;
    const name = filename.split(/[\\/]/).pop();
    const ext = name.match(/\.(docx|xlsx|pptx|pdf|txt|csv|json|md|tsv|png|jpe?g|webp)$/i)?.[1];
    if (!ext) return;
    const label = safeStem(name.slice(0, -1 - ext.length)) + '.' + ext.toLowerCase();
    map.set(container + '/' + file, { container, file, label, ext: ext.toLowerCase() });
  }
  take(event?.annotation);
  function fromPart(part) {
    if (Array.isArray(part?.annotations)) part.annotations.forEach(take);
  }
  fromPart(event?.part);
  const items = event?.response?.output || event?.output || [event?.item];
  if (Array.isArray(items))
    for (const item of items) {
      if (Array.isArray(item?.content)) item.content.forEach(fromPart);
    }
}
async function getReturnedFile(node, ref) {
  if (providerId() !== 'grsai' || node !== grsaiOrigin() || !$('apiKey').value.trim())
    throw Error('请切回生成时的 Grsai 节点并确认 Key。');
  const url = node + '/v1/containers/' + ref.container + '/files/' + ref.file + '/content';
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: headers().Authorization },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
    });
  } catch {
    throw Error('下载连接失败，请检查网络，或使用下方「导出文件」。');
  }
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || type.includes('text/html') || (type.includes('application/json') && ref.ext !== 'json'))
    throw Error('文件可能已过期或该渠道未开放下载。可改用下方「导出文件」。');
  const blob = await res.blob();
  const start = String.fromCharCode(...new Uint8Array(await blob.slice(0, 50).arrayBuffer()));
  if (
    !blob.size ||
    /^\s*<(?:!doctype html|html)/i.test(start) ||
    (['docx', 'xlsx', 'pptx'].includes(ref.ext) && !start.startsWith('PK\x03\x04')) ||
    (ref.ext === 'pdf' && !start.includes('%PDF-'))
  )
    throw Error('返回内容与文件类型不符，请改用「导出文件」。');
  downloadReplyBlob(blob, ref.label);
}
function showReturnedFiles(body, map, node) {
  const box = document.createElement('div'),
    help = document.createElement('p');
  box.className = 'returned-files';
  help.className = 'hint';
  help.textContent = map.size
    ? 'AI 返回的文件 · 请及时保存，刷新后下载入口会消失。'
    : '未收到可下载的文件标记。该渠道可能不支持此工具，可用「导出文件」保存回复。';
  box.append(help);
  for (const ref of map.values()) {
    const b = document.createElement('button'),
      result = document.createElement('div');
    result.setAttribute('role', 'status');
    b.type = 'button';
    b.textContent = '下载 ' + ref.label;
    b.onclick = async () => {
      b.disabled = true;
      result.textContent = '正在获取文件…';
      result.className = 'hint';
      try {
        await getReturnedFile(node, ref);
        result.textContent = '已发起下载，请查看浏览器下载列表。';
      } catch (e) {
        result.className = 'error';
        result.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    box.append(b, result);
  }
  body.after(box);
}
function replyBlocks(body) {
  function plain(el) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('button').forEach((b) => b.remove());
    copy.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    copy.querySelectorAll('img').forEach((i) => i.replaceWith(i.alt));
    return copy.textContent;
  }
  const blocks = [];
  for (const child of body.children) {
    if (child.matches('.md-grid')) blocks.push({ rows: tableRows(child.querySelector('table')) });
    else if (child.matches('ol,ul,blockquote')) {
      Array.from(child.children).forEach((line, i) => {
        const marker = child.matches('ol') ? i + 1 + '. ' : child.matches('ul') ? '• ' : '';
        blocks.push({ text: marker + plain(line) });
      });
    } else if (!child.matches('hr')) {
      blocks.push({ text: plain(child), level: child.matches('h1,h2,h3') ? Number(child.tagName[1]) : 0 });
    }
  }
  if (!blocks.length && body.textContent) blocks.push({ text: body.textContent });
  return blocks;
}
function sheetTextForCopy(rows) {
  return rows
    .map((row) =>
      row
        .map((value) => {
          const text = value.replace(/[\t\r\n]+/g, ' ');
          return /^\s*[=+@\-]/.test(text) && !/^[-+]?\d+(\.\d+)?$/.test(text) ? "'" + text : text;
        })
        .join('\t')
    )
    .join('\n');
}
function openReplyExport(body) {
  const blocks = replyBlocks(body),
    raw = body._rawContent ?? body.dataset.rawContent ?? body.textContent;
  if (!raw.trim()) return notify('收到回复后即可导出。');
  const tables = blocks.filter((b) => b.rows).map((b) => b.rows);
  const format = $('exportType'),
    dialog = $('exportDialog');
  $('excelOption').disabled = !tables.length;
  $('excelOption').textContent = tables.length
    ? 'Excel 工作簿 (.xlsx) · ' + tables.length + ' 张表'
    : 'Excel 工作簿 · 本条无表格';
  $('exportName').value = safeStem(
    blocks.find((b) => b.level)?.text || 'AI 回复 ' + new Date().toLocaleDateString('sv-SE')
  );
  format.value = 'docx';
  $('exportError').textContent = '';
  format.onchange = () => {
    $('exportHint').textContent = {
      docx: '保存正文、标题和可编辑的表格。图片请在聊天里单独下载。',
      xlsx: '只保存表格，每张表放在一个工作表中。单元格按文本保存。',
      pptx: '按标题分节，长文自动分页。表格按行转为文字，内容可编辑，不包含图片。',
      txt: '保存可阅读的纯文字，表格按制表符分列。',
      md: '保留原始 Markdown，含表格标记和代码。',
    }[format.value];
  };
  format.onchange();
  $('exportDownload').onclick = () => {
    try {
      const ext = format.value;
      const name = safeStem($('exportName').value.replace(/\.(docx|xlsx|pptx|txt|md)$/i, '')) + '.' + ext;
      let blob;
      if (ext === 'docx') blob = Office.word(blocks);
      else if (ext === 'pptx') blob = Office.slides(blocks, safeStem($('exportName').value));
      else if (ext === 'xlsx') blob = Office.excel(tables);
      else {
        const plain = () =>
          blocks.map((b) => (b.rows ? b.rows.map((row) => row.join('\t')).join('\n') : b.text)).join('\n\n');
        blob = new Blob([ext === 'md' ? raw : plain()], { type: 'text/plain;charset=utf-8' });
      }
      downloadReplyBlob(blob, name);
      dialog.close();
    } catch (e) {
      $('exportError').textContent = e.message || '生成失败，请尝试导出纯文本。';
    }
  };
  dialog.showModal();
}
$('exportDialog').addEventListener('close', () => {
  $('exportDownload').onclick = null;
  $('exportType').onchange = null;
});
$('filePreview').addEventListener('close', () => {
  $('previewText').textContent = '';
  $('previewSheet').replaceChildren();
  $('fileScope').replaceChildren();
  $('fileScope').onchange = null;
  $('confirmFileScope').onclick = null;
});
$('messages').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'export-files') return openReplyExport(btn.closest('.msg').querySelector('.msg-body'));
  const grid = btn.closest('.md-grid');
  if (!grid) return;
  if (action === 'flip-grid') {
    const active = grid.classList.toggle('cards');
    btn.setAttribute('aria-pressed', String(active));
    btn.textContent = active ? '表格阅读' : '卡片阅读';
    return;
  }
  const table = grid.querySelector('table'),
    rows = tableRows(table);
  if (action === 'copy-grid') copyText(sheetTextForCopy(rows), btn, table);
  if (action === 'save-grid') {
    try {
      downloadReplyBlob(Office.excel([rows]), safeStem(rows[0].slice(0, 2).join('与')) + '.xlsx');
    } catch (err) {
      notify(err.message);
    }
  }
});
