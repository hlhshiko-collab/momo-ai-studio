/* v18.3.0 chat quick navigation
 * Keeps navigation outside #messages so chat history and model context are unchanged.
 */
(() => {
  const messages = document.getElementById('messages');
  const workspace = document.getElementById('chatWorkspace');
  if (!messages || !workspace) return;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const nav = document.createElement('nav');
  nav.id = 'chatQuickNav';
  nav.className = 'chat-quick-nav';
  nav.setAttribute('aria-label', '聊天快速导航');

  const progress = document.createElement('span');
  progress.className = 'chat-quick-nav-progress';
  progress.setAttribute('aria-live', 'polite');
  progress.textContent = '0%';

  const topButton = document.createElement('button');
  topButton.type = 'button';
  topButton.className = 'chat-quick-nav-button';
  topButton.textContent = '↑ 顶部';
  topButton.setAttribute('aria-label', '跳转到聊天顶部');
  topButton.title = '跳转到聊天顶部';

  const bottomButton = document.createElement('button');
  bottomButton.type = 'button';
  bottomButton.className = 'chat-quick-nav-button chat-quick-nav-primary';
  bottomButton.textContent = '↓ 最新';
  bottomButton.setAttribute('aria-label', '跳转到最新消息');
  bottomButton.title = '跳转到最新消息';

  nav.append(progress, topButton, bottomButton);
  document.body.append(nav);

  let scheduled = false;
  let activeScrollHost = null;
  let resizeObserver = null;

  function isChatVisible() {
    return !document.body.classList.contains('video-view') &&
      !document.body.classList.contains('screen-view') &&
      workspace.getClientRects().length > 0;
  }

  function getScrollHost() {
    const style = window.getComputedStyle(messages);
    const canScrollInternally = /(auto|scroll)/.test(style.overflowY) &&
      messages.scrollHeight > messages.clientHeight + 4;
    return canScrollInternally ? messages : (document.scrollingElement || document.documentElement);
  }

  function getMetrics() {
    const host = getScrollHost();
    if (host === messages) {
      const max = Math.max(0, messages.scrollHeight - messages.clientHeight);
      return { host, max, position: clamp(messages.scrollTop, 0, max), enough: max > 180 };
    }

    const pageTop = host.scrollTop || window.scrollY || 0;
    const rect = messages.getBoundingClientRect();
    const start = rect.top + pageTop;
    const end = rect.bottom + pageTop;
    const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    const max = Math.max(0, end - start - viewport);
    const position = clamp(pageTop - start, 0, max);
    // Only show controls when the conversation itself is taller than the viewport.
    return { host, max, position, start, end, enough: max > 220 };
  }

  function update() {
    scheduled = false;
    if (!isChatVisible()) {
      nav.classList.remove('is-visible');
      return;
    }

    const metrics = getMetrics();
    const hasContent = messages.querySelector('.msg, .image-result, .request-progress');
    const shouldShow = !!hasContent && metrics.enough;
    nav.classList.toggle('is-visible', shouldShow);
    if (!shouldShow) return;

    const percent = metrics.max > 0
      ? Math.round(clamp(metrics.position / metrics.max, 0, 1) * 100)
      : 0;
    progress.textContent = percent + '%';
    progress.setAttribute('aria-label', '当前聊天阅读位置 ' + percent + '%');
    topButton.disabled = metrics.position <= 8;
    bottomButton.disabled = metrics.max - metrics.position <= 8;
  }

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(update);
  }

  function scrollToTop() {
    const host = getScrollHost();
    if (host === messages) {
      messages.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      messages.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function scrollToLatest() {
    const host = getScrollHost();
    if (host === messages) {
      messages.scrollTo({ top: messages.scrollHeight, behavior: 'smooth' });
      return;
    }
    const last = messages.lastElementChild;
    if (last) last.scrollIntoView({ behavior: 'smooth', block: 'end' });
    else messages.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  topButton.addEventListener('click', scrollToTop);
  bottomButton.addEventListener('click', scrollToLatest);

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  messages.addEventListener('scroll', scheduleUpdate, { passive: true });

  const mutationObserver = new MutationObserver(scheduleUpdate);
  mutationObserver.observe(messages, { childList: true, subtree: true, characterData: true });
  const bodyObserver = new MutationObserver(scheduleUpdate);
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(messages);
  }

  // Expose a small refresh hook for session switches and restored DOM caches.
  window.refreshChatQuickNav = scheduleUpdate;
  scheduleUpdate();
})();
