/* Keep pinch and pan gestures inside the image lightbox. */
(() => {
  const image = document.getElementById('lightboxImage');
  const lightbox = document.getElementById('imageLightbox');
  if (!image || !lightbox) return;

  const active = new Map();
  let scale = 1;
  let translateX = 0;
  let translateY = 0;
  let startDistance = 0;
  let startScale = 1;
  let lastPoint = null;

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function applyTransform() {
    if (scale <= 1.001) {
      scale = 1;
      translateX = 0;
      translateY = 0;
    }
    const maxX = Math.max(0, (image.clientWidth * (scale - 1)) / 2);
    const maxY = Math.max(0, (image.clientHeight * (scale - 1)) / 2);
    translateX = clamp(translateX, -maxX, maxX);
    translateY = clamp(translateY, -maxY, maxY);
    image.style.transform = 'translate3d(' + translateX + 'px,' + translateY + 'px,0) scale(' + scale + ')';
  }

  function resetLightboxZoom() {
    active.clear();
    scale = 1;
    translateX = 0;
    translateY = 0;
    startDistance = 0;
    startScale = 1;
    lastPoint = null;
    image.style.transform = 'none';
  }

  image.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') return;
    event.preventDefault();
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { image.setPointerCapture(event.pointerId); } catch (error) {}
    if (active.size === 2) {
      const points = Array.from(active.values());
      startDistance = distance(points[0], points[1]);
      startScale = scale;
      lastPoint = null;
    } else if (active.size === 1) {
      lastPoint = { x: event.clientX, y: event.clientY };
    }
  });

  image.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch' || !active.has(event.pointerId)) return;
    event.preventDefault();
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (active.size >= 2) {
      const points = Array.from(active.values());
      const currentDistance = distance(points[0], points[1]);
      if (startDistance > 0) {
        scale = clamp(startScale * currentDistance / startDistance, 1, 4);
        applyTransform();
      }
    } else if (active.size === 1 && scale > 1 && lastPoint) {
      translateX += event.clientX - lastPoint.x;
      translateY += event.clientY - lastPoint.y;
      lastPoint = { x: event.clientX, y: event.clientY };
      applyTransform();
    }
  });

  function endPointer(event) {
    if (event.pointerType !== 'touch') return;
    active.delete(event.pointerId);
    if (active.size === 1) {
      const remaining = Array.from(active.values())[0];
      lastPoint = { x: remaining.x, y: remaining.y };
    } else {
      lastPoint = null;
      startDistance = 0;
    }
  }
  image.addEventListener('pointerup', endPointer);
  image.addEventListener('pointercancel', endPointer);
  image.addEventListener('lostpointercapture', endPointer);

  lightbox.addEventListener('click', event => {
    if (event.target === lightbox) {
      // The existing lightbox close handler handles backdrop taps.
      resetLightboxZoom();
    }
  });

  window.resetLightboxZoom = resetLightboxZoom;
})();
