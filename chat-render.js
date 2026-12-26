/* Safe, lightweight Markdown renderer for assistant messages. Uses DOM APIs, never raw HTML. */
function appendInlineMarkdown(parent, text) {
  const tick = String.fromCharCode(96);
  const pattern = new RegExp(
    '(!\\[[^\\]]*\\]\\(https?:\\/\\/[^)\\s]+\\)|\\*\\*[^*]+\\*\\*|__[^_]+__|~~[^~]+~~|' +
      tick +
      '[^' +
      tick +
      ']+' +
      tick +
      '|\\*[^*\\n]+\\*|_[^_\\n]+_)',
    'g'
  );
  String(text)
    .split(pattern)
    .forEach((part) => {
      if (!part) return;
      let node = null;
      if (part.startsWith('![')) {
        const match = new RegExp('^!\\[([^\\]]*)\\]\\((https?:\\/\\/[^)\\s]+)\\)$').exec(part);
        if (match) {
          try {
            const url = new URL(match[2]);
            if (url.protocol === 'https:' || url.protocol === 'http:') {
              node = document.createElement('img');
              node.className = 'md-image';
              node.src = url.href;
              node.alt = match[1] || 'AI 生成图片';
              node.loading = 'lazy';
              node.referrerPolicy = 'no-referrer';
            }
          } catch (error) {}
        }
      } else if (part.startsWith('**') && part.endsWith('**')) {
        node = document.createElement('strong');
        node.textContent = part.slice(2, -2);
      } else if (part.startsWith('__') && part.endsWith('__')) {
        node = document.createElement('strong');
        node.textContent = part.slice(2, -2);
      } else if (part.startsWith('~~') && part.endsWith('~~')) {
        node = document.createElement('del');
        node.textContent = part.slice(2, -2);
      } else if (part.startsWith(tick) && part.endsWith(tick)) {
        node = document.createElement('code');
        node.className = 'md-inline-code';
        node.textContent = part.slice(1, -1);
      } else if (part.startsWith('*') && part.endsWith('*')) {
        node = document.createElement('em');
        node.textContent = part.slice(1, -1);
      } else if (part.startsWith('_') && part.endsWith('_')) {
        node = document.createElement('em');
        node.textContent = part.slice(1, -1);
      }
      parent.append(node || document.createTextNode(part));
    });
}
function renderAssistantMarkdown(body, source) {
  const raw = String(source ?? '');
  body._rawContent = raw;
  body.dataset.rawContent = raw;
  body.replaceChildren();
  const normalized = raw
    .replace(/\r\n?/g, '\n')
    .replace(/!\[([^\]]*)\]\s*\(\s*(https?:\/\/[^)\s]+)\s*\)/g, '![$1]($2)');
  const lines = normalized.split('\n');
  const tick = String.fromCharCode(96);
  const fencePattern = new RegExp('^\\s*(' + tick + '{3,}|~{3,})(.*)$');
  const isBlockStart = (line) =>
    /^\s{0,3}#{1,3}\s+/.test(line) ||
    /^\s*>/.test(line) ||
    /^\s*([-*+]\s+|\d+[.)]\s+)/.test(line) ||
    fencePattern.test(line) ||
    /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = fencePattern.exec(line);
    if (fence) {
      const marker = fence[1][0],
        code = [];
      i++;
      const closePattern = new RegExp('^\\s*' + (marker === tick ? tick : '~') + '{3,}\\s*$');
      while (i < lines.length && !closePattern.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const language = fence[2].trim().split(/\s+/)[0];
      const isText =
        !language || /^(text|plain|plaintext|txt|prompt|markdown|md|中文|提示词|文本)$/i.test(language);
      const block = document.createElement('div');
      block.className = 'md-block';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'msg-copy block-copy';
      copy.dataset.action = 'copy-block';
      copy.dataset.defaultText = isText ? '复制这段' : '复制代码';
      copy.textContent = copy.dataset.defaultText;
      const pre = document.createElement('pre');
      pre.className = isText ? 'md-prompt' : 'md-code';
      const codeEl = document.createElement('code');
      codeEl.textContent = code.join('\n');
      pre.append(codeEl);
      if (codeEl.textContent.trim()) {
        if (isText) {
          const use = document.createElement('button');
          use.type = 'button';
          use.className = 'msg-copy video-text';
          use.textContent = '用于视频';
          use.dataset.action = 'to-video';
          block.append(use);
        }
        block.append(copy);
      }
      block.append(pre);
      body.append(block);
      continue;
    }
    const heading = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const el = document.createElement('h' + heading[1].length);
      el.className = 'md-heading';
      appendInlineMarkdown(el, heading[2]);
      body.append(el);
      i++;
      continue;
    }
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      const hr = document.createElement('hr');
      hr.className = 'md-hr';
      body.append(hr);
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = document.createElement('blockquote');
      quote.className = 'md-quote';
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        const p = document.createElement('p');
        appendInlineMarkdown(p, lines[i].replace(/^\s*>\s?/, ''));
        quote.append(p);
        i++;
      }
      body.append(quote);
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line),
      unordered = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (ordered || unordered) {
      const list = document.createElement(ordered ? 'ol' : 'ul');
      list.className = 'md-list';
      while (i < lines.length) {
        const item = ordered ? /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]) : /^\s*[-*+]\s+(.+)$/.exec(lines[i]);
        if (!item) break;
        const li = document.createElement('li');
        appendInlineMarkdown(li, item[1]);
        list.append(li);
        i++;
      }
      body.append(list);
      continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i]);
      i++;
    }
    if (!paragraph.length) {
      paragraph.push(lines[i]);
      i++;
    }
    const p = document.createElement('p');
    p.className = 'md-paragraph';
    paragraph.forEach((part, index) => {
      if (index) p.append(document.createElement('br'));
      appendInlineMarkdown(p, part);
    });
    body.append(p);
  }
}

// Incremental Markdown. Freeze completed paragraphs and update only the unfinished tail.
// A blank line within a fenced prompt must never split its copy action.
const markdownStreams = new WeakMap();
function streamMarkdown(body, raw) {
  let state = markdownStreams.get(body);
  if (!state) {
    state = { offset: 0, first: null, timer: 0 };
    markdownStreams.set(body, state);
  }
  state.raw = raw;
  if (!state.timer) state.timer = setTimeout(() => paintStream(body, state), 90);
}
function paintStream(body, state, done = false) {
  state.timer = 0;
  const raw = state.raw;
  body._rawContent = body.dataset.rawContent = raw;
  const tail = raw.slice(state.offset);
  let fence = '',
    boundary = 0;
  if (!done) {
    const marker = String.fromCharCode(96);
    const opening = new RegExp('^\\s*(' + marker + '{3,}|~{3,})');
    for (const match of tail.matchAll(/[^\n]*\n/g)) {
      const line = match[0].trim();
      if (fence) {
        if (line.length >= 3 && line.split('').every((ch) => ch === fence)) fence = '';
      } else if (opening.test(line)) fence = line[0];
      if (!line && !fence) boundary = match.index + match[0].length;
    }
  }
  const prefix = document.createElement('div'),
    live = document.createElement('div');
  if (boundary) renderAssistantMarkdown(prefix, tail.slice(0, boundary));
  renderAssistantMarkdown(live, tail.slice(boundary));
  let cursor = state.first;
  function reconcile(node) {
    const next = cursor?.nextSibling;
    if (!cursor) body.append(node);
    else if (!cursor.isEqualNode(node)) {
      if (
        cursor.classList.contains('md-block') &&
        node.classList.contains('md-block') &&
        cursor.querySelector('pre').className === node.querySelector('pre').className &&
        cursor.querySelector('button') &&
        node.querySelector('button')
      ) {
        const code = cursor.querySelector('code'),
          text = node.querySelector('code').textContent;
        if (code.firstChild && text.startsWith(code.textContent))
          code.firstChild.appendData(text.slice(code.textContent.length));
        else code.textContent = text;
      } else cursor.replaceWith(node);
    }
    cursor = next;
  }
  Array.from(prefix.children).forEach(reconcile);
  const count = live.childElementCount;
  Array.from(live.children).forEach(reconcile);
  while (cursor) {
    const rest = cursor.nextSibling;
    cursor.remove();
    cursor = rest;
  }
  state.first = count ? body.children[body.childElementCount - count] : null;
  state.offset += boundary;
}
function finishMarkdown(body, raw) {
  const state = markdownStreams.get(body);
  if (state) {
    clearTimeout(state.timer);
    markdownStreams.delete(body);
    if (raw.startsWith(state.raw)) {
      state.raw = raw;
      paintStream(body, state, true);
      return;
    }
  }
  renderAssistantMarkdown(body, raw);
}

function interruptMarkdown(body, message) {
  const state = markdownStreams.get(body);
  if (!state?.raw) return finishMarkdown(body, message);
  finishMarkdown(body, state.raw);
  const notice = document.createElement('p');
  notice.className = 'error';
  notice.textContent = '回复中断，以上为已收到的内容。' + message;
  body.append(notice);
}
