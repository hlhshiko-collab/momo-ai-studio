/* Safe, lightweight Markdown renderer for assistant messages. Uses DOM APIs, never raw HTML. */
function appendInlineMarkdown(parent, text) {
  const tick = String.fromCharCode(96);
  const pattern = new RegExp('(!\\\\[[^\\\\]]*\\\\]\\\\(https?:\\\\/\\\\/[^)\\\\s]+\\\\)|\\\\*\\\\*[^*]+\\\\*\\\\*|__[^_]+__|~~[^~]+~~|' + tick + '[^' + tick + ']+' + tick + '|\\\\*[^*\\\\n]+\\\\*|_[^_\\\\n]+_)', 'g');
  String(text).split(pattern).forEach(part => {
    if (!part) return;
    let node = null;
    if (part.startsWith('![')) {
      const match = new RegExp('^!\\\\[([^\\\\]]*)\\\\]\\\\((https?:\\\\/\\\\/[^)\\\\s]+)\\\\)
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
    } else     if (part.startsWith('**') && part.endsWith('**')) { node = document.createElement('strong'); node.textContent = part.slice(2, -2); }
    else if (part.startsWith('__') && part.endsWith('__')) { node = document.createElement('strong'); node.textContent = part.slice(2, -2); }
    else if (part.startsWith('~~') && part.endsWith('~~')) { node = document.createElement('del'); node.textContent = part.slice(2, -2); }
    else if (part.startsWith(tick) && part.endsWith(tick)) { node = document.createElement('code'); node.className = 'md-inline-code'; node.textContent = part.slice(1, -1); }
    else if (part.startsWith('*') && part.endsWith('*')) { node = document.createElement('em'); node.textContent = part.slice(1, -1); }
    else if (part.startsWith('_') && part.endsWith('_')) { node = document.createElement('em'); node.textContent = part.slice(1, -1); }
    parent.append(node || document.createTextNode(part));
  });
}
function renderAssistantMarkdown(body, source) {
  const raw = String(source ?? '');
  body._rawContent = raw;
  body.dataset.rawContent = raw;
  body.replaceChildren();
  const normalized = raw.replace(/\r\n?/g, '\n').replace(/!\[([^\]]*)\]\s*\(\s*(https?:\/\/[^)\s]+)\s*\)/g, '![$1]($2)');
  const lines = normalized.split('\n');
  const tick = String.fromCharCode(96);
  const fencePattern = new RegExp('^\\s*(' + tick + '{3,}|~{3,})(.*)$');
  const isBlockStart = line => /^\s{0,3}#{1,3}\s+/.test(line) || /^\s*>/.test(line) || /^\s*([-*+]\s+|\d+[.)]\s+)/.test(line) || fencePattern.test(line) || /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = fencePattern.exec(line);
    if (fence) {
      const marker = fence[1][0], code = []; i++;
      const closePattern = new RegExp('^\\s*' + (marker === tick ? tick : '~') + '{3,}\\s*$');
      while (i < lines.length && !closePattern.test(lines[i])) { code.push(lines[i]); i++; }
      if (i < lines.length) i++;
      const pre = document.createElement('pre'); pre.className = 'md-code';
      const codeEl = document.createElement('code'); codeEl.textContent = code.join('\n');
      pre.append(codeEl); body.append(pre); continue;
    }
    const heading = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { const el = document.createElement('h' + heading[1].length); el.className = 'md-heading'; appendInlineMarkdown(el, heading[2]); body.append(el); i++; continue; }
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) { const hr = document.createElement('hr'); hr.className = 'md-hr'; body.append(hr); i++; continue; }
    if (/^\s*>/.test(line)) {
      const quote = document.createElement('blockquote'); quote.className = 'md-quote';
      while (i < lines.length && /^\s*>/.test(lines[i])) { const p = document.createElement('p'); appendInlineMarkdown(p, lines[i].replace(/^\s*>\s?/, '')); quote.append(p); i++; }
      body.append(quote); continue;
    }
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line), unordered = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (ordered || unordered) {
      const list = document.createElement(ordered ? 'ol' : 'ul'); list.className = 'md-list';
      while (i < lines.length) {
        const item = ordered ? /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]) : /^\s*[-*+]\s+(.+)$/.exec(lines[i]);
        if (!item) break;
        const li = document.createElement('li'); appendInlineMarkdown(li, item[1]); list.append(li); i++;
      }
      body.append(list); continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) { paragraph.push(lines[i]); i++; }
    if (!paragraph.length) { paragraph.push(lines[i]); i++; }
    const p = document.createElement('p'); p.className = 'md-paragraph';
    paragraph.forEach((part, index) => { if (index) p.append(document.createElement('br')); appendInlineMarkdown(p, part); });
    body.append(p);
  }
}
).exec(part);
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
    } else     if (part.startsWith('**') && part.endsWith('**')) { node = document.createElement('strong'); node.textContent = part.slice(2, -2); }
    else if (part.startsWith('__') && part.endsWith('__')) { node = document.createElement('strong'); node.textContent = part.slice(2, -2); }
    else if (part.startsWith('~~') && part.endsWith('~~')) { node = document.createElement('del'); node.textContent = part.slice(2, -2); }
    else if (part.startsWith(tick) && part.endsWith(tick)) { node = document.createElement('code'); node.className = 'md-inline-code'; node.textContent = part.slice(1, -1); }
    else if (part.startsWith('*') && part.endsWith('*')) { node = document.createElement('em'); node.textContent = part.slice(1, -1); }
    else if (part.startsWith('_') && part.endsWith('_')) { node = document.createElement('em'); node.textContent = part.slice(1, -1); }
    parent.append(node || document.createTextNode(part));
  });
}
function renderAssistantMarkdown(body, source) {
  const raw = String(source ?? '');
  body._rawContent = raw;
  body.dataset.rawContent = raw;
  body.replaceChildren();
  const normalized = raw.replace(/\r\n?/g, '\n').replace(/!\[([^\]]*)\]\s*\(\s*(https?:\/\/[^)\s]+)\s*\)/g, '![$1]($2)');
  const lines = normalized.split('\n');
  const tick = String.fromCharCode(96);
  const fencePattern = new RegExp('^\\s*(' + tick + '{3,}|~{3,})(.*)$');
  const isBlockStart = line => /^\s{0,3}#{1,3}\s+/.test(line) || /^\s*>/.test(line) || /^\s*([-*+]\s+|\d+[.)]\s+)/.test(line) || fencePattern.test(line) || /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = fencePattern.exec(line);
    if (fence) {
      const marker = fence[1][0], code = []; i++;
      const closePattern = new RegExp('^\\s*' + (marker === tick ? tick : '~') + '{3,}\\s*$');
      while (i < lines.length && !closePattern.test(lines[i])) { code.push(lines[i]); i++; }
      if (i < lines.length) i++;
      const pre = document.createElement('pre'); pre.className = 'md-code';
      const codeEl = document.createElement('code'); codeEl.textContent = code.join('\n');
      pre.append(codeEl); body.append(pre); continue;
    }
    const heading = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { const el = document.createElement('h' + heading[1].length); el.className = 'md-heading'; appendInlineMarkdown(el, heading[2]); body.append(el); i++; continue; }
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) { const hr = document.createElement('hr'); hr.className = 'md-hr'; body.append(hr); i++; continue; }
    if (/^\s*>/.test(line)) {
      const quote = document.createElement('blockquote'); quote.className = 'md-quote';
      while (i < lines.length && /^\s*>/.test(lines[i])) { const p = document.createElement('p'); appendInlineMarkdown(p, lines[i].replace(/^\s*>\s?/, '')); quote.append(p); i++; }
      body.append(quote); continue;
    }
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line), unordered = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (ordered || unordered) {
      const list = document.createElement(ordered ? 'ol' : 'ul'); list.className = 'md-list';
      while (i < lines.length) {
        const item = ordered ? /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]) : /^\s*[-*+]\s+(.+)$/.exec(lines[i]);
        if (!item) break;
        const li = document.createElement('li'); appendInlineMarkdown(li, item[1]); list.append(li); i++;
      }
      body.append(list); continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) { paragraph.push(lines[i]); i++; }
    if (!paragraph.length) { paragraph.push(lines[i]); i++; }
    const p = document.createElement('p'); p.className = 'md-paragraph';
    paragraph.forEach((part, index) => { if (index) p.append(document.createElement('br')); appendInlineMarkdown(p, part); });
    body.append(p);
  }
}
