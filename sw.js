const CACHE = 'momo-ai-studio-v20.4.0';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg?v=19',
  './chat-render.css?v=20.4',
  './chat-navigation.css?v=20.4',
  './studio.css?v=20.4',
  './lightbox-zoom.js',
  './chat-navigation.js?v=20.4',
  './chat-render.js?v=20.4',
  './dawn.webp',
  './sea.webp',
  './orbit.webp',
  './models.js?v=20.4',
  './office.js?v=20.4',
  './attachments.js?v=20.4',
  './core.js?v=20.4',
  './file-actions.js?v=20.4',
  './jobs.js?v=20.4',
  './video.js?v=20.4',
  './studio.js?v=20.4',
  './screen.js?v=20.4',
  './workspace.js?v=20.4',
  './workspace.css?v=20.4',
];
const INDEX_CACHE_KEY = new URL('./index.html', self.registration.scope).toString();

const SHARE_TARGET_PATH = new URL('./share-target/', self.registration.scope).pathname;
const SHARE_DB = 'momo-ai-studio-share-inbox-v1';
function saveSharedScreenImage(record) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(SHARE_DB, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
    };
    open.onerror = () => reject(open.error || new Error('Unable to open share inbox'));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('images', 'readwrite');
        const store = tx.objectStore('images');
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (Date.now() - row.value.createdAt > 600000) row.delete();
          row.continue();
        };
        store.put(record);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('Unable to store shared image'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('Share storage aborted'));
        };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}
async function handleSharedScreenImage(request) {
  const redirect = (value) =>
    Response.redirect(
      new URL('./?screen-share-error=' + encodeURIComponent(value), self.registration.scope).toString(),
      303
    );
  try {
    const form = await request.formData();
    const file = form.get('screenImage');
    if (
      !file ||
      typeof file.arrayBuffer !== 'function' ||
      (file.type && !file.type.startsWith('image/') && file.type !== 'application/octet-stream')
    )
      return redirect('invalid');
    if (file.size > 12 * 1024 * 1024) return redirect('too-large');
    const id =
      self.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    await saveSharedScreenImage({
      id,
      name: file.name || 'shared-screenshot',
      type: file.type || 'image/jpeg',
      size: file.size,
      blob: file,
      createdAt: Date.now(),
    });
    return Response.redirect(
      new URL('./?screen-share=' + encodeURIComponent(id), self.registration.scope).toString(),
      303
    );
  } catch (error) {
    return redirect('invalid');
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith('momo-ai-studio-') && key !== CACHE).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.pathname === SHARE_TARGET_PATH) {
    event.respondWith(handleSharedScreenImage(request));
    return;
  }
  if (request.method !== 'GET' || /\.apk(?:\.sha256)?$/i.test(url.pathname)) return;

  const isPage = request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/');
  if (isPage) {
    // Always prefer a fresh GitHub Pages document; only use cache when offline.
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(INDEX_CACHE_KEY, copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .open(CACHE)
            .then((cache) => cache.match(INDEX_CACHE_KEY).then((hit) => hit || cache.match(request)))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
    )
  );
});
