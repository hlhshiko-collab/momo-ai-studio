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
    nav.hidden = directory.hidden = !questions.length;
    scheduleUpdate();
  }

  function update() {
    scheduled = false;
    const rect = messages.getBoundingClientRect();
    const height = window.innerHeight;
    if (!questions.length || !rect.height) return;
    const inset = nav.offsetHeight + document.querySelector('.topbar').offsetHeight + 10;
    const range = Math.max(
      0,
      rect.height -
        height +
        inset +
        document.getElementById('composeDock').offsetHeight +
        document.getElementById('mobileNav').offsetHeight
    );
    const position = Math.max(0, Math.min(range, inset - messages.getBoundingClientRect().top));
    const percent = (range ? Math.round((100 * position) / range) : 100) + '%';
    if (progress.textContent !== percent) {
      progress.textContent = percent;
      progress.setAttribute('aria-label', '阅读进度 ' + percent);
      nav.style.setProperty('--read', percent);
    }
    topButton.disabled = position < 2;
    latest.disabled = position >= range - 4;
    latest.classList.toggle('new-text', !latest.disabled && document.body.classList.contains('request-busy'));
  }

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  }

  function jump(target, block) {
    const instant = reduceMotion.matches || document.body.classList.contains('request-busy');
    target.scrollIntoView({ behavior: instant ? 'instant' : 'smooth', block });
    scheduleUpdate();
  }
  directory.addEventListener('change', () => {
    const target = questions[directory.value];
    directory.value = '';
    if (!target) return;
    jump(target, 'start');
  });
  topButton.addEventListener('click', () => {
    jump(messages, 'start');
  });
  latest.addEventListener('click', () => {
    jump(messages, 'end');
  });

  // Sending positions the new turn once. Receiving text never scrolls, even after a manual jump.
  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.chatReading = {
    begin(card) {
      card.classList.add('text-progress');
      window.syncStudio?.();
      refreshQuestions();
      const question = questions.at(-1);
      if (question && messages.getClientRects().length) {
        question.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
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
