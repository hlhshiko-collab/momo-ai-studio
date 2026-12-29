// Shared web and Android controls. The Android-only capture flow lives in the bundled native.js.
(() => {
  const native = !!window.nativeStudio;
  const body = document.body;
  const positions = new Map();
  const locationKey = () => (workspace === 'chat' ? 'thread/' + activeSessionId : workspace);
  window.rememberPosition = () => positions.set(locationKey(), window.scrollY);
  window.studioPosition = () => positions.get(locationKey()) || 0;
  $('dayLabel').textContent = new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date());
  if (native) {
    $('hubVersion').textContent = '安卓识屏版 · v20.4';
    $('screenFrameStatus').textContent = '系统截图后点「分享 → AI Studio 识屏版 → 屏幕助手」，可先预览再提问。';
  }

  function showDrawer(starred = false) {
    $('hub').close();
    body.classList.remove('rail-hidden');
    if (!desktop.matches) body.classList.add('sessions-open');
    if (favoritesView !== starred) $('favoritesViewBtn').click();
    if (!starred) {
      if (archivedView) $('archivedViewBtn').click();
      $('sessionSearch').value = '';
      $('sessionSearch').dispatchEvent(new Event('input'));
    }
  }
  const hub = $('hub'),
    transfer = $('transfer');
  $('hubBtn').onclick = () => {
    $('myHistory').querySelector('small').textContent =
      sessions.filter((s) => s.messages?.length && !s.archivedAt).length + ' 条对话';
    $('myStars').querySelector('small').textContent = favorites.length + ' 条收藏';
    hub.showModal();
  };
  $('myHistory').onclick = $('moreSessions').onclick = () => showDrawer();
  $('myStars').onclick = () => showDrawer(true);
  $('myJobs').onclick = () => {
    hub.close();
    $('jobsOpen').click();
  };
  $('myData').onclick = () => openSettings('data');
  $('mySettings').onclick = $('connectStart').onclick = () => openSettings('connection');
  function openTransfer() {
    hub.close();
    body.classList.remove('sessions-open');
    transfer.showModal();
  }
  $('migrateStart').onclick = $('transferHelp').onclick = openTransfer;
  document.querySelectorAll('[data-install]').forEach((button) => (button.onclick = openTransfer));
  for (const [source, target] of [
    ['transferIn', 'restoreDataBtn'],
    ['transferOut', 'backupDataBtn'],
  ]) {
    $(source).onclick = () => {
      transfer.close();
      openSettings('data');
      if ($('settingsDetails').open) $(target).click();
    };
  }
  $('quickDocument').onclick = () => {
    if (readingPhotos || requestInProgress) return notify('请等待当前任务完成。');
    if (!$('prompt').value.trim()) $('prompt').placeholder = '选择文件，直接发送可总结内容…';
    $('documentFiles').click();
  };

  function dateTag(timestamp) {
    const date = new Date(timestamp);
    if (!Number.isFinite(+date)) return '';
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      : date.getMonth() + 1 + '月' + date.getDate() + '日';
  }
  let lastRows = '';
  window.updateEntry = (active, filled) => {
    if (filled && active === 'chat') return;
    if (!filled && body.classList.contains('reading')) window.toggleReading(false);
    if (active !== 'chat') {
      $('resumeWrap').hidden = $('startHere').hidden = true;
      return;
    }
    const recent = sessions
      .filter((s) => s.id !== activeSessionId && !s.archivedAt && s.messages?.length)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 2);
    $('startHere').hidden = !!$('apiKey').value.trim() || !!recent.length;
    $('resumeWrap').hidden = !recent.length;
    const check = JSON.stringify(recent.map((s) => [s.id, s.title, s.updatedAt]));
    if (lastRows === check) return;
    lastRows = check;
    $('resumeList').replaceChildren();
    for (const session of recent) {
      const b = document.createElement('button'),
        title = document.createElement('span'),
        time = document.createElement('small');
      title.textContent = session.title;
      time.textContent = dateTag(session.updatedAt);
      b.className = 'resume-item';
      b.append($('myHistory').firstElementChild.cloneNode(true), title, time);
      b.onclick = () => switchSession(session.id);
      $('resumeList').append(b);
    }
  };
  $('prompt').addEventListener('input', () => {
    if (!$('prompt').value) updatePhotoPrompt();
  });
  $('documentFiles').addEventListener('cancel', updatePhotoPrompt);

  // One tap to remove the editor while reading. Keep the same paragraph in place.
  window.toggleReading = (on) => {
    if (body.classList.contains('reading') === on) return;
    const btn = $('focusRead');
    const anchor = $('messages').getBoundingClientRect().top;
    const toolbar = $('chatQuickNav').getBoundingClientRect().bottom;
    body.classList.toggle('reading', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? '退出专注阅读' : '专注阅读';
    btn.setAttribute('aria-label', btn.title);
    btn.querySelector('use').setAttribute('href', on ? '#i-shrink' : '#i-expand');
    if (anchor < toolbar)
      window.scrollBy({ top: $('messages').getBoundingClientRect().top - anchor, behavior: 'instant' });
    window.refreshChatQuickNav?.();
  };
  $('focusRead').onclick = () => window.toggleReading(!body.classList.contains('reading'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) window.toggleReading(false);
  });
  window.studioBack = () => {
    if ($('imageLightbox').classList.contains('open')) {
      closeImageLightbox();
      return true;
    }
    const modal = Array.from(document.querySelectorAll('dialog[open]')).at(-1);
    if (modal) {
      modal.close();
      return true;
    }
    if (body.classList.contains('sessions-open')) {
      body.classList.remove('sessions-open');
      return true;
    }
    if (body.classList.contains('reading')) {
      window.toggleReading(false);
      return true;
    }
    if (workspace !== 'chat') {
      setWorkspace('chat');
      return true;
    }
    if (imageMode() && !requestInProgress && !readingPhotos) {
      goTo('chat');
      return true;
    }
    return false;
  };
  // Focus alone does not mean the system keyboard is open. Moving the editor
  // between pointerdown and click would swallow taps on the send button.
  let viewportWidth = innerWidth,
    fullHeight = innerHeight;
  const keyboard = () => {
    const h = window.visualViewport?.height || innerHeight;
    if (Math.abs(innerWidth - viewportWidth) > 40) {
      viewportWidth = innerWidth;
      fullHeight = innerHeight;
    }
    fullHeight = Math.max(fullHeight, innerHeight);
    const editing = document.activeElement?.matches(
      'textarea,input:not([type]),input[type=text],input[type=search]'
    );
    body.classList.toggle(
      'typing',
      !desktop.matches && fullHeight - h > 130 && (editing || body.classList.contains('typing'))
    );
  };
  window.visualViewport?.addEventListener('resize', keyboard);
  window.addEventListener('resize', keyboard);
  document.addEventListener('focusin', keyboard);
  const tips = {
    learn: '请结合画面和文字讲解重点，用通俗的话解释专业术语，并提炼三条复习要点。',
    translate: '请按画面顺序逐句翻译成中文，保留原文对照，标出关键短语。看不清的地方请明确标注。',
    shoot: '请从构图、光线、色彩和主体表现四方面点评照片，给出下次拍摄和后期调整的具体建议。',
  };
  const question = $('screenQuestion'),
    initial = question.value;
  document.querySelectorAll('[data-screen-tip]').forEach(
    (b) =>
      (b.onclick = () => {
        if (
          question.value.trim() &&
          question.value !== initial &&
          !Object.values(tips).includes(question.value) &&
          !confirm('用预设问题替换当前问题？')
        )
          return;
        question.value = tips[b.dataset.screenTip];
        document
          .querySelectorAll('[data-screen-tip]')
          .forEach((t) => t.setAttribute('aria-pressed', String(t === b)));
      })
  );
  question.addEventListener('input', () =>
    document.querySelectorAll('[data-screen-tip]').forEach((t) => t.removeAttribute('aria-pressed'))
  );

  // Explicit saves only. Skip common key strings and any configured provider secret.
  const snippetKey = 'ai_studio_snippets_20';
  const sensitive = (value) =>
    /(?:\bsk-[\w-]{8,}|bearer\s+\S{8,})/i.test(value) ||
    [
      $('apiKey').value,
      $('videoApiKey')?.value,
      providerConfig?.profiles?.grsai?.apiKey,
      providerConfig?.profiles?.momo?.apiKey,
    ].some((key) => key?.trim() && value.includes(key.trim()));
  function snippets() {
    try {
      const items = JSON.parse(safeStoreGet(snippetKey) || '[]');
      return Array.isArray(items) ? items.filter((x) => typeof x === 'string' && !sensitive(x)) : [];
    } catch {
      return [];
    }
  }
  window.exportSnippets = snippets;
  window.mergeSnippets = (items) => {
    if (!Array.isArray(items)) return true;
    const combined = [
      ...new Set([
        ...snippets(),
        ...items.filter((x) => typeof x === 'string' && x.trim() && x.length <= 16000 && !sensitive(x)),
      ]),
    ];
    return safeStoreSet(snippetKey, JSON.stringify(combined.slice(0, 100))) && combined.length <= 100;
  };
  const common = [
    ['拍摄方案', examples.photo],
    ['优化提示词', examples.prompt],
    ['分镜脚本', examples.script],
    ['课堂笔记', '请把所附资料整理成分章节的课堂笔记，保留原文出现的页码，列出核心术语、易混点和自测题。'],
    ['活动报道', '请根据我提供的时间、地点、活动过程和成果，写一份校园活动简讯。请标注待补信息，不要虚构细节。'],
  ];
  const visuals = [
    ['雾野清晨', examples.dawn],
    ['橘色晚风', examples.sea],
    ['星环之夜', examples.orbit],
    [
      '精修原图',
      '请保持参考图的构图、主体身份和原有光线，适当平衡高光与阴影，保留真实纹理，统一色调，不额外增加物件。',
    ],
    [
      '产品静物',
      '一只手工釉陶杯放在浅色木桌上，侧后方柔和的窗光呈现杯壁的细微纹理，亚麻布点缀，构图克制，背景留白。',
    ],
  ];
  const motion = [
    ['缓慢推进', examples.motion],
    [
      '环绕展示',
      '以主体为中心做小幅度水平环绕，保留主体比例、纹理和背景空间关系，柔和侧光，运动平稳，末尾缓慢停下。',
    ],
    [
      '校园开场',
      '从建筑树影的特写开始，镜头平缓抬升，视野逐渐打开，露出清晨校园与走过的学生。色温和光向保持一致，环境声自然。',
    ],
  ];
  let target, choices;
  function renderSnips(saved) {
    $('builtIns').setAttribute('aria-pressed', String(!saved));
    $('savedSnips').setAttribute('aria-pressed', String(saved));
    const list = $('snippetList');
    list.replaceChildren();
    $('snippetNote').textContent = '';
    const options = saved ? snippets().map((text) => [text.split('\n')[0].slice(0, 23), text]) : choices;
    for (const [title, text] of options) {
      const box = document.createElement('div'),
        el = document.createElement('button'),
        b = document.createElement('b'),
        sample = document.createElement('span');
      b.textContent = title;
      sample.textContent = text;
      el.append(b, sample);
      el.onclick = () => {
        if (target.disabled || target.readOnly) return;
        if (target.value.trim() && target.value !== text && !confirm('替换当前输入的文字？已选附件会保留。'))
          return;
        $('snips').close();
        target.value = text;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.focus();
        target.scrollIntoView({ block: 'nearest' });
      };
      box.append(el);
      if (saved) {
        const remove = document.createElement('button');
        remove.textContent = '删除';
        remove.className = 'text';
        remove.onclick = () => {
          if (!confirm('删除这条已保存的提示词？')) return;
          if (safeStoreSet(snippetKey, JSON.stringify(snippets().filter((s) => s !== text)))) renderSnips(true);
          else $('snippetNote').textContent = '删除失败，请检查本机存储。';
        };
        box.append(remove);
      }
      list.append(box);
    }
    if (!options.length) list.textContent = '在输入框里写好常用提示词，再点「保存当前输入」。';
  }
  function openSnips() {
    hub.close();
    target = workspace === 'video' ? $('videoPrompt') : workspace === 'screen' ? question : $('prompt');
    choices =
      workspace === 'video'
        ? motion
        : workspace === 'screen'
          ? Object.values(tips).map((x, i) => [['课程讲解', '画面翻译', '摄影点评'][i], x])
          : imageMode()
            ? visuals
            : common;
    $('keepSnippet').disabled = !target.value.trim();
    renderSnips(false);
    $('snips').showModal();
  }
  $('mySnips').onclick = openSnips;
  document.querySelectorAll('[data-ideas]').forEach((b) => (b.onclick = openSnips));
  $('builtIns').onclick = () => renderSnips(false);
  $('savedSnips').onclick = () => renderSnips(true);
  $('keepSnippet').onclick = () => {
    const text = target.value.trim(),
      list = snippets();
    if (!text || sensitive(text)) return ($('snippetNote').textContent = '请移除密钥等敏感内容后再保存。');
    if (text.length > 16000 || (!list.includes(text) && list.length >= 100))
      return ($('snippetNote').textContent = '最多保存 100 条，每条最多 16000 个字符。');
    if (!safeStoreSet(snippetKey, JSON.stringify([text, ...list.filter((v) => v !== text)])))
      return ($('snippetNote').textContent = '本机存储不足。');
    renderSnips(true);
    $('snippetNote').textContent = '已保存到我的提示词。';
  };
  syncStudio();
})();
