// The reading bar is a sibling of #messages. Its contents never enter a prompt or backup.
(() => {
  const messages = document.getElementById('messages');
  const nav = document.getElementById('chatQuickNav');
  if (!nav || !messages) return;
  const directory = nav.querySelector('select');
  const progress = nav.querySelector('.chat-quick-nav-progress');
  const topButton = nav.querySelector('[data-jump="top"]');
  const latest = nav.querySelector('[data-jump="latest"]');
  const composer = document.getElementById('chatForm');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let questions = [];
  let scheduled = false;
  let following = true;
  let pendingTarget = null;
  let lastY = window.scrollY;

  function refreshQuestions() {
    questions = Array.from(messages.querySelectorAll('.msg.user'));
    const title = new Option('问题目录 · ' + questions.length, '');
    title.disabled = true;
    directory.replaceChildren(title);
    questions.forEach((question, index) => {
      const text = question.querySelector('.msg-body').textContent.trim().replace(/\s+/g, ' ');
      const excerpt = Array.from(text.slice(0, 100)).slice(0, 40).join('');
      directory.add(
        new Option(index + 1 + '. ' + excerpt + (text.length > excerpt.length ? '…' : ''), String(index))
      );
    });
    directory.value = '';
    directory.hidden = !questions.length;
    scheduleUpdate();
  }

  function update() {
    scheduled = false;
    const rect = messages.getBoundingClientRect();
    const height = window.innerHeight;
    // Use the message column alone for the threshold so the bar cannot toggle itself.
    const show = rect.height > height + 80 && questions.length > 0;
    if (nav.hidden !== !show) nav.hidden = !show;
    if (!show) return;
    const inset = nav.offsetHeight + document.querySelector('.topbar').offsetHeight + 10;
    const range = rect.height - height + inset + document.getElementById('composeDock').offsetHeight;
    const position = Math.max(0, Math.min(range, inset - messages.getBoundingClientRect().top));
    const percent = Math.round((100 * position) / range) + '%';
    if (progress.textContent !== percent) {
      progress.textContent = percent;
      progress.setAttribute('aria-label', '阅读进度 ' + percent);
      nav.style.setProperty('--read', percent);
    }
    topButton.disabled = position < 2;
    latest.disabled = position >= range - 4;
  }

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  }

  function jump(target, block) {
    const instant = reduceMotion.matches || document.body.classList.contains('request-busy');
    target.scrollIntoView({ behavior: instant ? 'instant' : 'smooth', block });
    lastY = window.scrollY;
    scheduleUpdate();
  }
  directory.addEventListener('change', () => {
    const target = questions[directory.value];
    directory.value = '';
    if (!target) return;
    following = false;
    jump(target, 'start');
  });
  topButton.addEventListener('click', () => {
    following = false;
    jump(messages, 'start');
  });
  latest.addEventListener('click', () => {
    following = true;
    jump(messages, 'end');
  });

  // Only pause auto-scrolling. The model continues to stream while the user reads.
  window.addEventListener(
    'scroll',
    () => {
      const y = Math.max(0, window.scrollY);
      if (document.body.classList.contains('request-busy')) {
        if (y < lastY - 1) following = false;
        else if (y > lastY && messages.getBoundingClientRect().bottom <= window.innerHeight + 8) following = true;
      }
      lastY = y;
      scheduleUpdate();
    },
    { passive: true }
  );
  window.chatReading = {
    begin() {
      following = true;
      lastY = window.scrollY;
    },
    follow(target) {
      // Coalesce bursts of tokens into one layout read per frame.
      if (!following) return;
      if (!pendingTarget)
        requestAnimationFrame(() => {
          const el = pendingTarget;
          pendingTarget = null;
          if (!following || !el?.isConnected) return;
          if (el.getBoundingClientRect().bottom > composer.getBoundingClientRect().top) {
            el.closest('.msg').scrollIntoView({ block: 'end', behavior: 'instant' });
          }
        });
      pendingTarget = target;
    },
  };

  window.addEventListener('resize', scheduleUpdate, { passive: true });
  new MutationObserver(refreshQuestions).observe(messages, { childList: true });
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(scheduleUpdate);
    [messages, composer, document.getElementById('chatWorkspace')].forEach((el) => observer.observe(el));
  }
  window.refreshChatQuickNav = scheduleUpdate;
  refreshQuestions();
})();
