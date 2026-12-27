// Browser-only Office Open XML. Read selected document parts only, never macros,
// external relationships or embedded objects. Use platform inflate with a hard cap.
const Office = (() => {
  const MB = 1024 * 1024;
  const utf8 = new TextEncoder(),
    decoder = new TextDecoder('utf-8', { fatal: true });
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  function checksum(bytes) {
    let crc = 0xffffffff;
    for (const n of bytes) crc = crcTable[(crc ^ n) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  const corrupt = '文档损坏或格式与扩展名不符，请用 WPS 或 Office 重新另存。';
  function requirePart(valid, reason = corrupt) {
    if (!valid) throw Error(reason);
  }
  async function archive(file) {
    const data = new Uint8Array(await file.arrayBuffer()),
      view = new DataView(data.buffer);
    const u16 = (p) => view.getUint16(p, true),
      u32 = (p) => view.getUint32(p, true);
    requirePart(data.length >= 22);
    requirePart(u32(0) !== 0xe011cfd0, '这是加密文档或旧版 Office 文件，请先解除密码并另存为新版格式。');
    let end = data.length - 22;
    while (
      end >= Math.max(0, data.length - 65557) &&
      (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== data.length)
    )
      end--;
    requirePart(end >= Math.max(0, data.length - 65557) && !u16(end + 4) && !u16(end + 6));
    const count = u16(end + 10),
      entries = new Map();
    let pos = u32(end + 16),
      expanded = 0;
    requirePart(count <= 8000 && pos + u32(end + 12) <= end, '文档结构过大，请拆分后上传。');
    for (let i = 0; i < count; i++) {
      requirePart(pos + 46 <= end && u32(pos) === 0x02014b50);
      const nameLength = u16(pos + 28),
        name = decoder.decode(data.subarray(pos + 46, pos + 46 + nameLength));
      requirePart(!(u16(pos + 8) & 1), '请先解除文档密码。');
      entries.set(name, {
        method: u16(pos + 10),
        crc: u32(pos + 16),
        compressed: u32(pos + 20),
        size: u32(pos + 24),
        local: u32(pos + 42),
      });
      pos += 46 + nameLength + u16(pos + 30) + u16(pos + 32);
    }
    const error = '解压后的文档太大，建议拆成几个文件或另存为 CSV、TXT。';
    async function xml(name) {
      const entry = entries.get(name);
      requirePart(entry);
      const { local, method, crc, size, compressed } = entry;
      expanded += size;
      requirePart(size <= 12 * MB && expanded <= 28 * MB, error);
      requirePart(local + 30 <= end && u32(local) === 0x04034b50);
      const start = local + 30 + u16(local + 26) + u16(local + 28);
      requirePart(start + compressed <= end);
      let bytes = data.subarray(start, start + compressed);
      if (method === 8) {
        let inflater;
        try {
          inflater = new DecompressionStream('deflate-raw');
        } catch {
          throw Error(
            window.nativeStudio
              ? '此设备需要更新 Android System WebView 后才能解压文档，也可在新版浏览器使用网页版。'
              : '浏览器版本过旧，请更新 Chrome，或将文档转为 PDF。'
          );
        }
        const input = new Blob([bytes]).stream().pipeThrough(inflater).getReader();
        bytes = new Uint8Array(size);
        let n = 0;
        try {
          while (true) {
            const chunk = await input.read();
            if (chunk.done) break;
            requirePart(n + chunk.value.length <= size, error);
            bytes.set(chunk.value, n);
            n += chunk.value.length;
          }
          requirePart(n === size);
        } finally {
          await input.cancel().catch(() => {});
        }
      } else requirePart(method === 0 && compressed === size);
      requirePart(checksum(bytes) === crc);
      const raw = decoder.decode(bytes);
      requirePart(!/<!DOCTYPE|<!ENTITY/i.test(raw), '不支持含外部实体声明的文档。');
      const doc = new DOMParser().parseFromString(raw, 'application/xml');
      requirePart(!doc.getElementsByTagName('parsererror').length);
      return doc;
    }
    return { xml, has: (name) => entries.has(name) };
  }
  const nodes = (el, key) => Array.from(el.getElementsByTagNameNS('*', key));
  const rich = (el) =>
    nodes(el, 't')
      .map((x) => x.textContent)
      .join('');
  function relations(doc, base) {
    const map = new Map();
    for (const rel of nodes(doc, 'Relationship')) {
      if (rel.getAttribute('TargetMode') === 'External') continue;
      const target = rel.getAttribute('Target') || '';
      if (!target || /(?:^|\/)\.\.(?:\/|$)|[\\:]/.test(target)) continue;
      map.set(
        rel.getAttribute('Id'),
        target.startsWith('/') ? target.slice(1) : base + '/' + target.replace(/^\.\//, '')
      );
    }
    return map;
  }
  const rid = (el) =>
    el.getAttribute('r:id') || Array.from(el.attributes).find((a) => a.localName === 'id' && a.namespaceURI)?.value;
  function wordText(body) {
    const out = [];
    function walk(el) {
      if (['del', 'instrText', 'object', 'drawing', 'pict', 'moveFrom'].includes(el.localName)) return;
      if (el.localName === 't') {
        out.push(el.textContent);
        return;
      }
      if (el.localName === 'br' || el.localName === 'cr') out.push('\n');
      if (el.localName === 'tab') out.push('\t');
      for (const child of el.children) walk(child);
      if (el.localName === 'tc') {
        if (out.at(-1) === '\n') out.pop();
        out.push('\t');
      }
      if (el.localName === 'p' || el.localName === 'tr') out.push('\n');
    }
    walk(body);
    return out.join('').replace(/\t\n/g, '\n').trim();
  }
  // Display common numbers as meaningful text without evaluating workbook formulas.
  async function cellFormat(zip, workbook) {
    const modern = /^(1|true)$/i.test(nodes(workbook, 'workbookPr')[0]?.getAttribute('date1904') || '');
    const formats = [];
    if (zip.has('xl/styles.xml')) {
      const doc = await zip.xml('xl/styles.xml');
      const custom = new Map(
        nodes(doc, 'numFmt').map((x) => [x.getAttribute('numFmtId'), x.getAttribute('formatCode') || ''])
      );
      for (const xf of nodes(doc, 'cellXfs')[0]?.children || []) {
        const id = xf.getAttribute('numFmtId'),
          n = Number(id);
        const spec = (custom.get(id) || '').split(';')[0].replace(/"[^"]*"|\\.|\[[^\]]+\]/g, '');
        const date =
          (n >= 14 && n <= 17) ||
          n === 22 ||
          (n >= 27 && n <= 31) ||
          (n >= 34 && n <= 36) ||
          (n >= 50 && n <= 58) ||
          /[yd]/i.test(spec);
        const time = (n >= 18 && n <= 22) || n === 32 || n === 33 || n === 45 || n === 47 || /[hs]/i.test(spec);
        const percent = n === 9 || n === 10 || spec.includes('%');
        if (n === 46 || /\[(h+|m+|s+)\]/i.test(custom.get(id) || '')) formats.push(null);
        else formats.push({ date, time, percent });
      }
    }
    return (raw, style) => {
      const fmt = formats[style],
        v = Number(raw);
      if (!fmt || !Number.isFinite(v) || !raw) return raw;
      if (fmt.percent) return Number((v * 100).toPrecision(13)) + '%';
      if ((!fmt.date && !fmt.time) || v < 0 || v >= 2958466) return raw;
      const days = Math.floor(v);
      const epoch = modern ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30);
      const dt = new Date(epoch + Math.round(v * 86400000));
      const iso = dt.toISOString();
      const day = !modern && days === 60 ? '1900-02-29' : iso.slice(0, 10);
      return [fmt.date ? day : '', fmt.time ? iso.slice(11, 19) : ''].filter(Boolean).join(' ');
    };
  }

  function sheetText(doc, strings, format) {
    const hidden = new Uint8Array(16384);
    for (const col of nodes(doc, 'col')) {
      if (!/^(1|true)$/i.test(col.getAttribute('hidden'))) continue;
      const start = Number(col.getAttribute('min')),
        end = Number(col.getAttribute('max'));
      if (start >= 1 && end >= start && end <= 16384) hidden.fill(1, start - 1, end);
    }

    const lines = [];
    let length = 0;
    for (const row of nodes(doc, 'row')) {
      if (/^(1|true)$/i.test(row.getAttribute('hidden'))) continue;
      const cells = [];
      for (const cell of nodes(row, 'c')) {
        const addr = cell.getAttribute('r') || '';
        const col = addr.match(/^[A-Z]{1,3}/)?.[0];
        const at = col ? Array.from(col).reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
        requirePart(at < 16384);
        if (hidden[at]) continue;
        let text = nodes(cell, 'v')[0]?.textContent || '';
        const type = cell.getAttribute('t');
        if (type === 'inlineStr') text = rich(cell);
        else if (type === 's' && text !== '') text = strings[Number(text)] ?? '';
        else if (type === 'b') text = text === '1' ? 'TRUE' : 'FALSE';
        else if (text && (!type || type === 'n')) text = format(text, Number(cell.getAttribute('s')));
        else if (!text && nodes(cell, 'f')[0]) text = '=' + nodes(cell, 'f')[0].textContent;
        if (!text) continue;
        length += text.length + 1;
        requirePart(length <= 2000000, '工作表内容超过 200 万字，请拆分工作簿。');
        cells[at] = text.replace(/[\r\n\t]+/g, ' ');
      }
      if (cells.length) {
        length += cells.length;
        requirePart(length <= 2000000, '工作表过大，请拆分工作簿。');
        lines.push(cells.join('\t'));
      }
    }
    return lines.join('\n');
  }
  async function read(file, type) {
    const zip = await archive(file),
      sections = [];
    let length = 0;
    function add(label, text) {
      if (!text.trim()) return;
      length += text.length;
      requirePart(length <= 3000000, '提取的文字超过 300 万字，请分开上传。');
      sections.push({ label, text });
    }
    if (type === 'docx') {
      const doc = await zip.xml('word/document.xml');
      add('正文', wordText(doc.documentElement));
    } else if (type === 'xlsx') {
      const workbook = await zip.xml('xl/workbook.xml');
      const rel = relations(await zip.xml('xl/_rels/workbook.xml.rels'), 'xl');
      const strings = zip.has('xl/sharedStrings.xml')
        ? nodes(await zip.xml('xl/sharedStrings.xml'), 'si').map(rich)
        : [];
      const format = await cellFormat(zip, workbook);
      for (const sheet of nodes(workbook, 'sheet')) {
        if (['hidden', 'veryHidden'].includes(sheet.getAttribute('state'))) continue;
        const path = rel.get(rid(sheet));
        if (!path?.startsWith('xl/worksheets/')) continue;
        add(sheet.getAttribute('name') || '工作表', sheetText(await zip.xml(path), strings, format));
      }
    } else if (type === 'pptx') {
      const slides = nodes(await zip.xml('ppt/presentation.xml'), 'sldId');
      const rel = relations(await zip.xml('ppt/_rels/presentation.xml.rels'), 'ppt');
      for (const [i, slide] of slides.entries()) {
        const path = rel.get(rid(slide));
        if (!path?.startsWith('ppt/slides/')) continue;
        const doc = await zip.xml(path);
        if (/^(0|false)$/i.test(doc.documentElement.getAttribute('show'))) continue;
        add('第 ' + (i + 1) + ' 页', nodes(doc, 'p').map(rich).filter(Boolean).join('\n'));
      }
    }
    requirePart(sections.length, '没有提取到正文，扫描件或纯图片课件请转为 PDF，或上传截图识别。');
    return sections;
  }

  // Small store-only ZIP writer. Text cells stay literal, including leading '='.
  function pack(files, type) {
    const content = [],
      directory = [];
    let offset = 0,
      total = 0;
    for (const [path, xml] of Object.entries(files)) {
      const name = utf8.encode(path),
        bytes = utf8.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml);
      const local = new Uint8Array(30 + name.length),
        entry = new DataView(local.buffer);
      entry.setUint32(0, 0x04034b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 0x800, true);
      entry.setUint16(12, 33, true);
      entry.setUint32(14, checksum(bytes), true);
      entry.setUint32(18, bytes.length, true);
      entry.setUint32(22, bytes.length, true);
      entry.setUint16(26, name.length, true);
      local.set(name, 30);
      const central = new Uint8Array(46 + name.length),
        record = new DataView(central.buffer);
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);
      central.set(local.subarray(4, 30), 6);
      record.setUint32(42, offset, true);
      central.set(name, 46);
      content.push(local, bytes);
      directory.push(central);
      offset += local.length + bytes.length;
      total += central.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, directory.length, true);
    end.setUint16(10, directory.length, true);
    end.setUint32(12, total, true);
    end.setUint32(16, offset, true);
    return new Blob([...content, ...directory, end], {
      type: 'application/vnd.openxmlformats-officedocument.' + type,
    });
  }
  const esc = (s) =>
    String(s)
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const ns = 'http://schemas.openxmlformats.org/';
  const relNS = ns + 'officeDocument/2006/relationships';
  const relationList = (items) =>
    '<Relationships xmlns="' +
    ns +
    'package/2006/relationships">' +
    items
      .map(
        ([kind, target], i) =>
          '<Relationship Id="rId' + (i + 1) + '" Type="' + relNS + '/' + kind + '" Target="' + target + '"/>'
      )
      .join('') +
    '</Relationships>';
  function packageFiles(root, types) {
    return {
      '[Content_Types].xml':
        '<Types xmlns="' +
        ns +
        'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        Object.entries(types)
          .map(
            ([path, type]) =>
              '<Override PartName="/' +
              path +
              '" ContentType="application/vnd.openxmlformats-officedocument.' +
              type +
              '+xml"/>'
          )
          .join('') +
        '</Types>',
      '_rels/.rels': relationList([['officeDocument', root]]),
    };
  }
  function word(blocks) {
    function para(value, level = 0, header = false) {
      const text = esc(value).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
      return (
        '<w:p><w:pPr><w:spacing w:before="' +
        (level ? 210 : 0) +
        '" w:after="' +
        (header ? 60 : 120) +
        '" w:line="340"/>' +
        (level ? '<w:outlineLvl w:val="' + (level - 1) + '"/>' : '') +
        '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="微软雅黑"/>' +
        (level || header ? '<w:b/>' : '') +
        '<w:color w:val="' +
        (header ? 'FFFFFF' : level ? '155846' : '213633') +
        '"/><w:sz w:val="' +
        [22, 34, 29, 25][level] +
        '"/></w:rPr><w:t xml:space="preserve">' +
        text +
        '</w:t></w:r></w:p>'
      );
    }
    function table(rows) {
      const width = Math.floor(9300 / rows[0].length);
      const border = ['top', 'bottom', 'left', 'right', 'insideH', 'insideV']
        .map((k) => '<w:' + k + ' w:val="single" w:sz="5" w:color="D9E5DF"/>')
        .join('');
      return (
        '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' +
        border +
        '</w:tblBorders></w:tblPr><w:tblGrid>' +
        rows[0].map(() => '<w:gridCol w:w="' + width + '"/>').join('') +
        '</w:tblGrid>' +
        rows
          .map(
            (row, i) =>
              '<w:tr>' +
              (!i ? '<w:trPr><w:tblHeader/></w:trPr>' : '') +
              row
                .map(
                  (value) =>
                    '<w:tc><w:tcPr><w:tcW w:w="' +
                    width +
                    '" w:type="dxa"/><w:shd w:fill="' +
                    (!i ? '156451' : i % 2 ? 'FFFFFF' : 'EFF6F2') +
                    '"/></w:tcPr>' +
                    para(value, 0, !i) +
                    '</w:tc>'
                )
                .join('') +
              '</w:tr>'
          )
          .join('') +
        '</w:tbl>'
      );
    }
    const path = 'word/document.xml',
      files = packageFiles(path, { [path]: 'wordprocessingml.document.main' });
    files[path] =
      '<w:document xmlns:w="' +
      ns +
      'wordprocessingml/2006/main"><w:body>' +
      blocks.map((b) => (b.rows ? table(b.rows) : para(b.text, b.level))).join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1250" w:right="1250" w:bottom="1250" w:left="1250" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>';
    return pack(files, 'wordprocessingml.document');
  }
  function colName(i) {
    return (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  }
  function excel(tables) {
    const root = 'xl/workbook.xml',
      types = { [root]: 'spreadsheetml.sheet.main', 'xl/styles.xml': 'spreadsheetml.styles' };
    const sheets = tables.map((rows, i) => 'worksheets/sheet' + (i + 1) + '.xml');
    for (const path of sheets) types['xl/' + path] = 'spreadsheetml.worksheet';
    const files = packageFiles(root, types),
      sheetNS = ns + 'spreadsheetml/2006/main';
    files[root] =
      '<workbook xmlns="' +
      sheetNS +
      '" xmlns:r="' +
      relNS +
      '"><sheets>' +
      sheets
        .map((_, i) => '<sheet name="表格 ' + (i + 1) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>')
        .join('') +
      '</sheets></workbook>';
    files['xl/_rels/workbook.xml.rels'] = relationList([
      ...sheets.map((p) => ['worksheet', p]),
      ['styles', 'styles.xml'],
    ]);
    files['xl/styles.xml'] =
      '<styleSheet xmlns="' +
      sheetNS +
      '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF156451"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    tables.forEach((rows, i) => {
      const cols = rows[0]
        .map((_, c) => {
          const width = rows
            .slice(0, 200)
            .reduce(
              (w, row) => Math.max(w, Math.min(55, 3 + (row[c] || '').replace(/[^\x00-\x7f]/g, 'xx').length)),
              15
            );
          return '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + width + '" customWidth="1"/>';
        })
        .join('');
      const body = rows
        .map(
          (row, r) =>
            '<row r="' +
            (r + 1) +
            '">' +
            row
              .map((value, c) => {
                requirePart(value.length <= 32767, '单元格文字超出 Excel 限制，请改存为 Word 或纯文本。');
                return (
                  '<c r="' +
                  colName(c) +
                  (r + 1) +
                  '" t="inlineStr" s="' +
                  (r === 0 ? 1 : 0) +
                  '"><is><t xml:space="preserve">' +
                  esc(value).replace(/_x(?=[0-9a-f]{4}_)/gi, '_x005F_x') +
                  '</t></is></c>'
                );
              })
              .join('') +
            '</row>'
        )
        .join('');
      files['xl/' + sheets[i]] =
        '<worksheet xmlns="' +
        sheetNS +
        '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
        cols +
        '</cols><sheetData>' +
        body +
        '</sheetData></worksheet>';
    });
    return pack(files, 'spreadsheetml.sheet');
  }
  // Text-outline export. Keep every section editable and split long lines by
  // visual width before pagination. Table rows become labelled text records.
  function outlinePages(blocks, fallback) {
    const pages = [];
    let heading = '',
      lines = [],
      used = 0;
    function flush() {
      if (!lines.length && !heading) return;
      requirePart(pages.length < 160, '提纲超过 160 页，请缩短回复或改用 Word。');
      pages.push({ heading: heading || fallback, lines });
      lines = [];
      used = 0;
    }
    function wrap(text, width) {
      const out = [];
      let line = '',
        size = 0;
      for (const c of text.replace(/\t/g, '  ')) {
        const n = /[ -~]/.test(c) ? (/[MW@#%]/.test(c) ? 1 : 0.62) : 1.05;
        if (size + n > width || c === '\n') {
          if (line.trim()) out.push(line);
          line = '';
          size = 0;
        }
        if (c !== '\n') {
          line += c;
          size += n;
        }
      }
      if (line.trim()) out.push(line);
      return out;
    }
    function add(value) {
      const rows = wrap(value, 38);
      if (used && rows.length < 10 && used + rows.length > 10) flush();
      rows.forEach((row, i) => {
        if (used >= 10) flush();
        lines.push({ row, start: !i });
        used++;
      });
    }
    for (const b of blocks) {
      if (b.level) {
        flush();
        const pieces = wrap(b.text, 27);
        heading = pieces.shift() || fallback;
        if (pieces.length) add(pieces.join('\n'));
      } else if (b.rows) {
        const [head, ...data] = b.rows;
        if (!data.length) add(head.join('   ·   '));
        for (const row of data)
          add(row.map((v, i) => (i === 0 ? v : [head[i], v].filter(Boolean).join('  '))).join('   ·   '));
      } else add(b.text || '');
    }
    flush();
    requirePart(pages.length, '没有可导出的文字。');
    return pages;
  }
  function slides(blocks, fallback) {
    const pages = outlinePages(blocks, Array.from(fallback).slice(0, 26).join(''));
    const root = 'ppt/presentation.xml',
      master = 'slideMasters/slideMaster1.xml',
      layout = 'slideLayouts/slideLayout1.xml';
    const types = {
      [root]: 'presentationml.presentation.main',
      ['ppt/' + master]: 'presentationml.slideMaster',
      ['ppt/' + layout]: 'presentationml.slideLayout',
      'ppt/theme/theme1.xml': 'theme',
    };
    const paths = pages.map((_, i) => 'slides/slide' + (i + 1) + '.xml');
    for (const path of paths) types['ppt/' + path] = 'presentationml.slide';
    const files = packageFiles(root, types);
    const xmlns =
      ' xmlns:p="' +
      ns +
      'presentationml/2006/main" xmlns:r="' +
      relNS +
      '" xmlns:a="' +
      ns +
      'drawingml/2006/main"';
    const emu = (n) => Math.round(n * 12700);
    const fill = (val) => '<a:solidFill><a:srgbClr val="' + val + '"/></a:solidFill>';
    const tree = (shapes) =>
      '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      shapes +
      '</p:spTree>';
    const flags = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
    files[root] =
      '<p:presentation' +
      xmlns +
      '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' +
      paths.map((_, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') +
      '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
    files['ppt/_rels/presentation.xml.rels'] = relationList([
      ['slideMaster', master],
      ...paths.map((path) => ['slide', path]),
    ]);
    files['ppt/' + master] =
      '<p:sldMaster' +
      xmlns +
      '><p:cSld>' +
      tree('') +
      '</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';
    files['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = relationList([
      ['slideLayout', '../' + layout],
      ['theme', '../theme/theme1.xml'],
    ]);
    files['ppt/' + layout] =
      '<p:sldLayout' +
      xmlns +
      ' type="blank"><p:cSld name="空白">' +
      tree('') +
      '</p:cSld>' +
      flags +
      '</p:sldLayout>';
    files['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = relationList([['slideMaster', '../' + master]]);
    const scheme = {
      dk1: '203832',
      lt1: 'FFFFFF',
      dk2: '146554',
      lt2: 'F4F8F6',
      accent1: '176955',
      accent2: 'DA934D',
      accent3: '669992',
      accent4: '617A85',
      accent5: 'BB795D',
      accent6: '75926B',
      hlink: '176955',
      folHlink: '476573',
    };
    const ph = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    const fonts = '<a:latin typeface="Calibri"/><a:ea typeface="微软雅黑"/><a:cs typeface="Arial"/>';
    files['ppt/theme/theme1.xml'] =
      '<a:theme' +
      xmlns +
      ' name="青瓷"><a:themeElements><a:clrScheme name="青瓷">' +
      Object.entries(scheme)
        .map(([key, value]) => '<a:' + key + '><a:srgbClr val="' + value + '"/></a:' + key + '>')
        .join('') +
      '</a:clrScheme><a:fontScheme name="正文"><a:majorFont>' +
      fonts +
      '</a:majorFont><a:minorFont>' +
      fonts +
      '</a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="基础"><a:fillStyleLst>' +
      ph.repeat(3) +
      '</a:fillStyleLst><a:lnStyleLst>' +
      [6350, 12700, 19050].map((w) => '<a:ln w="' + w + '">' + ph + '</a:ln>').join('') +
      '</a:lnStyleLst><a:effectStyleLst>' +
      '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) +
      '</a:effectStyleLst><a:bgFillStyleLst>' +
      ph.repeat(3) +
      '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
    pages.forEach(({ heading, lines }, index) => {
      let id = 1;
      function shape(name, x, y, width, height, background = '', paragraphs = '', align = 't') {
        return (
          '<p:sp><p:nvSpPr><p:cNvPr id="' +
          ++id +
          '" name="' +
          name +
          '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' +
          emu(x) +
          '" y="' +
          emu(y) +
          '"/><a:ext cx="' +
          emu(width) +
          '" cy="' +
          emu(height) +
          '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
          (background ? fill(background) : '<a:noFill/>') +
          '<a:ln><a:noFill/></a:ln></p:spPr>' +
          (paragraphs
            ? '<p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="' +
              align +
              '" wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>' +
              paragraphs +
              '</p:txBody>'
            : '') +
          '</p:sp>'
        );
      }
      function text(value, size, color, bold = false, gap = 0, right = false) {
        return (
          '<a:p><a:pPr algn="' +
          (right ? 'r' : 'l') +
          '"><a:lnSpc><a:spcPts val="' +
          Math.round(size * 151) +
          '"/></a:lnSpc><a:spcBef><a:spcPts val="' +
          gap * 100 +
          '"/></a:spcBef><a:buNone/></a:pPr><a:r><a:rPr lang="zh-CN" sz="' +
          size * 100 +
          '" b="' +
          Number(bold) +
          '">' +
          fill(color) +
          fonts +
          '</a:rPr><a:t>' +
          esc(value) +
          '</a:t></a:r></a:p>'
        );
      }
      const cover = !lines.length;
      const size = lines.length > 8 ? 17 : lines.length > 6 ? 19 : 21;
      const content =
        shape('强调线', 56, 43, 42, 5, cover ? '9AD7BE' : '176955') +
        shape(
          '章节',
          56,
          cover ? 148 : 66,
          848,
          cover ? 220 : 55,
          '',
          text(heading, cover && Array.from(heading).length <= 19 ? 40 : 28, cover ? 'FFFFFF' : '155846', true),
          cover ? 'ctr' : 't'
        ) +
        (cover
          ? ''
          : shape(
              '正文',
              56,
              139,
              848,
              335,
              '',
              lines.map(({ row, start }, i) => text(row, size, '203832', false, start && i ? 6 : 0)).join('')
            )) +
        shape('页脚分隔线', 56, 480, 848, 1, cover ? '4E8676' : 'D5E4DC') +
        shape(
          '页码',
          640,
          491,
          264,
          27,
          '',
          text(index + 1 + '  /  ' + pages.length, 12, cover ? 'DCEFE4' : '4B7165', false, 0, true)
        );
      files['ppt/' + paths[index]] =
        '<p:sld' +
        xmlns +
        '><p:cSld><p:bg><p:bgPr>' +
        fill(cover ? '135949' : 'FBFCFA') +
        '</p:bgPr></p:bg>' +
        tree(content) +
        '</p:cSld>' +
        flags +
        '</p:sld>';
      files['ppt/slides/_rels/slide' + (index + 1) + '.xml.rels'] = relationList([['slideLayout', '../' + layout]]);
    });
    return pack(files, 'presentationml.presentation');
  }
  return { read, word, excel, slides };
})();
