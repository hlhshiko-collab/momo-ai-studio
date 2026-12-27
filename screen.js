let screenLatestImage = null;
function screenStatus(message) {
  $('screenStatus').textContent = message;
}
function screenFrameStatus(message) {
  $('screenFrameStatus').textContent = message;
}
function screenSetImage(dataUrl, label) {
  screenLatestImage = dataUrl;
  $('screenImagePreview').src = dataUrl;
  $('screenImagePreview').hidden = false;
  $('screenUploadBtn').hidden = true;
  $('screenClearBtn').disabled = false;
  screenFrameStatus(label + '；截图已就绪，尚未发送给 AI。');
}
function clearScreenImage() {
  screenLatestImage = null;
  $('screenImagePreview').removeAttribute('src');
  $('screenImagePreview').hidden = true;
  $('screenUploadBtn').hidden = false;
  $('screenClearBtn').disabled = true;
  screenFrameStatus('尚未选择截图。');
  screenStatus('截图已清除。');
}
function readSharedScreenRecord(id) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('momo-ai-studio-share-inbox-v1', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error || new Error('无法打开系统分享暂存区'));
    request.onsuccess = () => {
      const db = request.result;
      let value = null;
      try {
        const tx = db.transaction('images', 'readwrite'),
          store = tx.objectStore('images'),
          get = store.get(id);
        get.onsuccess = () => {
          value = get.result || null;
          store.delete(id);
        };
        get.onerror = () => {
          try {
            tx.abort();
          } catch {}
        };
        tx.oncomplete = () => {
          db.close();
          resolve(value);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('读取分享截图失败'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('读取分享截图失败'));
        };
      } catch (err) {
        db.close();
        reject(err);
      }
    };
  });
}
function loadSharedScreenImage() {
  const params = new URLSearchParams(location.search),
    id = params.get('screen-share'),
    error = params.get('screen-share-error');
  if (!id && !error) return;
  setWorkspace('screen');
  if (error) {
    screenStatus(
      error === 'too-large'
        ? '分享的图片超过 12 MB，请从相册重新选择。'
        : '没有收到有效图片，请改用「从相册选择截图」。'
    );
    history.replaceState({}, '', location.pathname);
    return;
  }
  readSharedScreenRecord(id)
    .then(async (record) => {
      if (!record?.blob) throw new Error('分享内容已过期或不存在');
      const file = new File([record.blob], record.name || 'shared-screenshot.jpg', {
        type: record.type || 'image/jpeg',
      });
      if (file.size > 12 * 1024 * 1024) throw new Error('截图超过 12 MB');
      screenSetImage((await preparePhoto(file, 12 * 1024 * 1024)).dataUrl, '已从手机系统分享载入：' + file.name);
      screenStatus('系统分享的截图已载入。输入问题后点击「分析截图」。');
    })
    .catch((err) => {
      screenStatus('读取系统分享截图失败：' + err.message + '。你可以改用「从相册选择截图」。');
    })
    .finally(() => history.replaceState({}, '', location.pathname));
}
$('screenUploadBtn').addEventListener('click', () => $('screenUploadInput').click());
$('pickAndAsk').onclick = () => {
  if (requestInProgress || state.pendingImages.length || state.pendingFiles.length || $('prompt').value.trim()) {
    screenStatus('请先完成当前对话里的草稿或附件，再选择截图。');
    return;
  }
  if (!canAskWithPhoto() || !selectedModel()) {
    openSettings('models');
    status('请先选择支持识图的对话模型。');
    return;
  }
  if (!$('apiKey').value.trim()) {
    openSettings('connection');
    return;
  }
  $('quickShot').click();
};
async function handleScreenInput(e) {
  const input = e.currentTarget,
    quick = input.id === 'quickShot';
  const file = input.files?.[0];
  if (!file) return;
  input.value = '';
  stopSharing();
  clearScreenImage();
  if (file.size > 12 * 1024 * 1024) {
    screenStatus('截图不能超过 12 MB，请先压缩图片。');
    return;
  }
  try {
    const { dataUrl } = await preparePhoto(file, 12 * 1024 * 1024);
    if (workspace !== 'screen') return;
    screenSetImage(dataUrl, '已选择截图：' + file.name);
    screenStatus('截图已载入。输入问题后点击「分析截图」。');
    if (quick) $('screenAskBtn').click();
  } catch (err) {
    screenStatus('读取截图失败：' + err.message);
  }
}
$('screenUploadInput').onchange = handleScreenInput;
$('quickShot').onchange = handleScreenInput;
$('screenClearBtn').addEventListener('click', clearScreenImage);
$('screenOpenChatBtn').addEventListener('click', () => setWorkspace('chat'));
$('screenAskBtn').addEventListener('click', () => {
  if (!screenLatestImage) {
    screenStatus('请先从相册选择一张手机截图。');
    return;
  }
  if (requestInProgress || readingPhotos) {
    screenStatus('正在处理上一条请求或图片，请稍后再试。');
    return;
  }
  if (!canAskWithPhoto()) {
    screenStatus('当前是生图模式，请在下方选择视觉对话模型。');
    openSettings('models');
    return;
  }
  const model = selectedModel();
  if (!model) {
    openSettings('models');
    status('请先获取并选择支持视觉输入的聊天模型。');
    return;
  }
  if (state.pendingImages.length || state.pendingFiles.length || $('prompt').value.trim()) {
    screenStatus('当前对话有待发草稿，请先处理草稿或新建会话。');
    return;
  }
  if (!$('apiKey').value.trim()) {
    openSettings('connection');
    return;
  }
  const dataUrl = screenLatestImage;
  state.pendingImages.push({
    name: 'phone-screen-screenshot.jpg',
    mimeType: dataUrl.split(';')[0].slice(5),
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    size: Math.floor(dataUrl.length * 0.75),
  });
  renderPendingImages();
  const question = $('screenQuestion').value.trim() || '请解释当前屏幕截图中的内容。';
  $('prompt').value = '请结合截图回答。' + question;
  setWorkspace('chat');
  $('chatForm').requestSubmit();
});

// Sharing is opt-in. Only the current frame can be submitted, always by an explicit action.
let displayStream = null,
  frameTimer = null,
  miniWindow = null;
const displayVideo = document.createElement('video');
displayVideo.muted = true;
displayVideo.playsInline = true;
function captureFrame() {
  if (!displayStream || !displayVideo.videoWidth) return;
  const c = document.createElement('canvas');
  const scale = Math.min(1, 1920 / displayVideo.videoWidth);
  c.width = Math.round(displayVideo.videoWidth * scale);
  c.height = Math.round(displayVideo.videoHeight * scale);
  c.getContext('2d').drawImage(displayVideo, 0, 0, c.width, c.height);
  screenSetImage(c.toDataURL('image/jpeg', 0.9), '已在本机更新预览');
  if (miniWindow && !miniWindow.closed) miniWindow.document.querySelector('img').src = screenLatestImage;
}
function stopSharing() {
  clearInterval(frameTimer);
  if (miniWindow && !miniWindow.closed) miniWindow.close();
  miniWindow = null;
  if (displayStream) {
    displayStream.getTracks().forEach((track) => track.stop());
    displayStream = null;
    displayVideo.srcObject = null;
    screenStatus('共享已结束，保留最后一帧供本次提问。');
  }
  $('shareDesktop').textContent = '共享屏幕';
  $('popScreen').hidden = true;
}
$('screenClearBtn').addEventListener('click', stopSharing);
$('shareDesktop').hidden = !navigator.mediaDevices?.getDisplayMedia;
$('shareDesktop').onclick = async () => {
  if (displayStream) {
    stopSharing();
    return;
  }
  try {
    displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    if (workspace !== 'screen') {
      stopSharing();
      return;
    }
    displayStream.getVideoTracks()[0].onended = stopSharing;
    displayVideo.srcObject = displayStream;
    await displayVideo.play();
    if (!displayStream) return;
    captureFrame();
    frameTimer = setInterval(captureFrame, 3000);
    $('shareDesktop').textContent = '停止共享';
    $('popScreen').hidden = !window.documentPictureInPicture;
    screenStatus('共享中，每 3 秒在本机刷新。点击分析将发送这一帧并结束共享。');
  } catch {
    stopSharing();
    screenStatus('未开启共享，可改用上传截图。');
  }
};
$('popScreen').onclick = async () => {
  if (!displayStream || !window.documentPictureInPicture) return;
  try {
    miniWindow = await window.documentPictureInPicture.requestWindow({ width: 360, height: 310 });
    const doc = miniWindow.document;
    const img = doc.createElement('img');
    img.src = screenLatestImage;
    img.alt = '屏幕预览';
    img.style.cssText = 'width:100%;height:calc(100vh - 84px);object-fit:contain';
    const ask = doc.createElement('button');
    ask.textContent = '分析当前画面并结束共享';
    ask.style.cssText =
      'display:block;margin:8px auto;background:#146858;color:white;border:none;font-size:15px;border-radius:14px;padding:12px 18px';
    ask.onclick = () => {
      $('screenAskBtn').click();
      if (miniWindow && !miniWindow.closed) miniWindow.close();
      window.focus();
    };
    doc.body.append(img, ask);
  } catch {
    screenStatus('此浏览器无法打开小窗，请在本页分析。');
  }
};
window.addEventListener('pagehide', stopSharing);
loadSharedScreenImage();
