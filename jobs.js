// Only metadata is stored. A task always stays on its original node.
// Retrying is limited to GET requests. A POST may already have been billed.
const VIDEO_TASKS_KEY = 'momo_ai_studio_video_tasks_v1';
const IMAGE_TASKS_KEY = 'studio_image_tasks_v19';
const runningJobs = new Set();
const videoProgress = new Map();
const taskTime = (t) => Number(t.createdAt) || 0;
const jobNames = {
  running: '生成中',
  succeeded: '已完成',
  violation: '未通过审核',
  failed: '失败',
  paused: '待查询',
  submitting: '提交中',
};
function taskList(kind) {
  try {
    const raw = JSON.parse(safeStoreGet(kind === 'video' ? VIDEO_TASKS_KEY : IMAGE_TASKS_KEY) || '[]');
    return Array.isArray(raw)
      ? raw
          .filter((t) => t && typeof t.id === 'string' && !t.id.startsWith('pending-'))
          .map((t) => ({ ...t, kind }))
      : [];
  } catch {
    return [];
  }
}
function saveJob(task) {
  const list = taskList(task.kind).filter((t) => t.id !== task.id);
  const key = task.kind === 'video' ? VIDEO_TASKS_KEY : IMAGE_TASKS_KEY;
  const keep = [task, ...list]
    .sort((a, b) => taskTime(b) - taskTime(a))
    .filter((t, i) => i < 30 || ['running', 'paused'].includes(t.status));
  if (!safeStoreSet(key, JSON.stringify(keep))) notify('本机空间不足，请记下任务 ID ' + task.id);
  renderJobs();
}
function createButton(label, action) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.onclick = action;
  return el;
}
function paintJobs(target, tasks) {
  target.replaceChildren();
  if (!tasks.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = '还没有任务。提交生成后，可以在这里跟踪进度。';
    target.append(empty);
    return;
  }
  for (const t of tasks) {
    const isVideo = t.kind === 'video';
    const item = document.createElement('div');
    item.className = 'job';
    const content = document.createElement('div'),
      title = document.createElement('b'),
      meta = document.createElement('small');
    title.textContent = isVideo ? t.prompt || 'Wan 3.0' : t.model || '图片生成';
    const waiting = ['running', 'paused'].includes(t.status);
    const state = waiting && !runningJobs.has(t.id) ? '待查询' : jobNames[t.status] || '未知';
    const value = videoProgress.get(t.id);
    meta.textContent = [
      state + (isVideo && Number.isFinite(value) ? ' ' + value + '%' : ''),
      isVideo ? videoCatalog[t.model]?.name || 'Wan 3.0' : '',
      isVideo ? t.aspectRatio : '',
      t.resolution,
      isVideo && t.duration ? t.duration + ' 秒' : '',
      Number.isFinite(t.usage?.credits) ? t.usage.credits + ' 积分' : '',
      t.elapsed ? formatElapsed(t.elapsed) : '',
      new Date(taskTime(t)).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    ]
      .filter(Boolean)
      .join(' · ');
    content.append(title, meta);
    if (isVideo && t.prompt) {
      const reuse = createButton('复用提示词和参数', () => reuseVideoTask(t));
      reuse.className = 'text reuse-job';
      reuse.disabled = videoBusy;
      content.append(reuse);
    }
    item.append(content);
    if (isVideo && t.url && /^https?:\/\//i.test(t.url)) {
      item.append(
        createButton('预览', () => {
          $('tasks').close();
          setWorkspace('video');
          showVideoResult(t.url);
          $('videoOutput').scrollIntoView({ block: 'center' });
        })
      );
    } else if (waiting || (t.status === 'succeeded' && !isVideo)) {
      const btn = createButton(runningJobs.has(t.id) ? '查询中' : waiting ? '继续查询' : '取回图片', () =>
        resumeJob(t)
      );
      btn.disabled = runningJobs.has(t.id) || (isVideo ? videoBusy : requestInProgress);
      item.append(btn);
    }
    target.append(item);
  }
}
function renderJobs() {
  const video = taskList('video'),
    all = [...video, ...taskList('image')].sort((a, b) => taskTime(b) - taskTime(a));
  $('jobsOpen').querySelector('i').hidden = !all.some((t) => ['running', 'paused'].includes(t.status));
  if ($('tasks').open) paintJobs($('jobList'), all);
  paintJobs($('videoHistory'), video.slice(0, 6));
}
$('jobsOpen').onclick = () => {
  $('tasks').showModal();
  renderJobs();
};
async function jobRequest(baseUrl, key, payload, id) {
  const post = payload != null;
  const path = post ? '/v1/api/generate' : '/v1/api/result?id=' + encodeURIComponent(id);
  const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json' };
  if (post) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), post ? 180000 : 30000);
  let res;
  try {
    res = await fetch(baseUrl + path, {
      method: post ? 'POST' : 'GET',
      headers,
      signal: controller.signal,
      body: post ? JSON.stringify(payload) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.status === 'failed' || data.status === 'violation' || data.error) {
      const reason = data?.error?.message || data?.error || data?.message || '接口返回 HTTP ' + res.status;
      throw Object.assign(Error((data?.status === 'violation' ? '未通过审核 · ' : '') + reason), {
        terminal: ['failed', 'violation'].includes(data?.status) ? data.status : null,
        retryable: [408, 429].includes(res.status) || res.status >= 500,
      });
    }
    return data;
  } catch (e) {
    if (!res)
      throw Object.assign(Error(post ? '未收到提交确认，请先在服务商后台核实，以免重复计费。' : '查询连接中断。'), {
        retryable: !post,
      });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
async function trackJob(t, connection, onProgress, payload = null) {
  const { baseUrl, key } = connection;
  let data = null;
  if (payload) {
    data = await jobRequest(baseUrl, key, payload);
    if (!data.id && data.status !== 'succeeded') throw Error('未返回任务 ID，请在后台核实任务后再操作。');
    t.id = data.id || '';
    t.node = baseUrl;
    t.status = 'running';
  }
  const originalStatus = t.status;
  let failures = 0;
  runningJobs.add(t.id);
  try {
    for (let i = 0; i < 450; i++) {
      if (!data) {
        try {
          data = await jobRequest(baseUrl, key, null, t.id);
          failures = 0;
        } catch (e) {
          if (!e.retryable || ++failures >= 4) throw e;
          onProgress(null, '查询中断，正在重试 ' + failures + '/3');
          await new Promise((r) => setTimeout(r, 2000 * failures));
          continue;
        }
      }
      if (data.id && t.id && data.id !== t.id) throw Error('返回的任务 ID 不匹配。');
      if (data.usage) t.usage = data.usage;
      if (data.status === 'succeeded') {
        const urls = (data.results || [])
          .map((r) => r?.url)
          .filter((s) => typeof s === 'string' && /^https?:\/\//i.test(s));
        if (!urls.length) throw Error('服务商未返回有效结果链接。');
        t.status = 'succeeded';
        t.elapsed = t.elapsed || Date.now() - t.createdAt;
        if (t.kind === 'video') t.url = urls[0];
        return urls;
      }
      if (data.status !== 'running' && data.status !== 'pending' && data.status !== 'queued')
        throw Error('未知任务状态，请稍后重新查询。');
      t.status = 'running';
      t.progress = Number.isFinite(data.progress) ? Math.max(0, Math.min(100, data.progress)) : null;
      if (t.kind === 'video') videoProgress.set(t.id, t.progress);
      if (i === 0) saveJob(t);
      onProgress(t.progress, t.progress == null ? '已提交，等待服务商返回进度…' : '正在生成');
      data = null;
      await new Promise((r) => setTimeout(r, i === 0 ? 1800 : 4000));
    }
    throw Error('等待已超时。');
  } catch (e) {
    t.status = e.terminal || (originalStatus === 'succeeded' ? originalStatus : 'paused');
    throw Error(e.message + (t.status === 'paused' ? ' 可在「生成任务」继续查询。' : ''));
  } finally {
    runningJobs.delete(t.id);
    videoProgress.delete(t.id);
    if (t.id) saveJob(t);
  }
}
function imageProgress(tracker) {
  return (progress, label) => updateProgress(tracker, label + (progress == null ? '' : ' ' + progress + '%'));
}
async function submitImageJob(baseUrl, auth, payload, tracker) {
  const t = { kind: 'image', model: payload.model, sessionId: activeSessionId, createdAt: Date.now() };
  const results = await trackJob(t, { baseUrl, key: auth.Authorization.slice(7) }, imageProgress(tracker), payload);
  results.forEach((url, i) => addImageResult(url, '生成图片 ' + (i + 1)));
  return results.length;
}
async function resumeJob(t) {
  if (runningJobs.has(t.id)) return;
  const video = t.kind === 'video';
  const connection = video
    ? videoConnection()
    : { baseUrl: grsaiOrigin(), key: providerConfig.profiles.grsai.apiKey.trim() };
  $('tasks').close();
  if (!connection.key || (t.node && connection.baseUrl !== t.node)) {
    openSettings(video && ($('videoSource').value === 'own' || providerId() !== 'grsai') ? 'video' : 'connection');
    status(
      '请切回提交时的 Grsai ' +
        (t.node ? (t.node.includes('dakka') ? '国内' : '全球') + '节点和' : '') +
        ' Key，再继续查询。'
    );
    return;
  }
  if (video) {
    if (!videoBusy) {
      setWorkspace('video');
      await runVideoTask(t, connection);
    }
    return;
  }
  if (requestInProgress) return;
  if (t.sessionId !== activeSessionId) {
    if (!sessions.some((s) => s.id === t.sessionId)) {
      notify('原会话已删除。');
      return;
    }
    switchSession(t.sessionId);
  }
  setWorkspace('chat');
  setRequestBusy(true);
  $('sendBtn').disabled = true;
  const tracker = beginProgress('重新获取图片');
  try {
    const urls = await trackJob(t, connection, imageProgress(tracker));
    urls.forEach((u, i) => addImageResult(u, '取回的图片 ' + (i + 1)));
    finishProgress(tracker, true, '图片已取回。');
  } catch (e) {
    finishProgress(tracker, false, e.message);
  } finally {
    finishChatRequest();
    renderJobs();
  }
}
