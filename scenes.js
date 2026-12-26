// Original miniature landscape illustrations. Draw each print once at a bounded size.
// No external thumbnails, remote fonts, canvas readback or inference requests.
(() => {
  const cache = new Map();
  const W = 1024,
    H = 580,
    pi = Math.PI;
  function print(type) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    let seed = 3847;
    const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    function gradient(g, colors) {
      colors.forEach((s, i) => g.addColorStop(i / (colors.length - 1), s));
      return g;
    }
    const sky = (a, b, ...colors) => gradient(c.createLinearGradient(0, a, 0, b), colors);
    function box(fill, x = 0, y = 0, w = W, h = H) {
      c.fillStyle = fill;
      c.fillRect(x, y, w, h);
    }
    function circle(x, y, r, fill) {
      c.fillStyle = fill;
      c.beginPath();
      c.arc(x, y, r, 0, pi * 2);
      c.fill();
    }
    function haze(x, y, r, ...colors) {
      const fill = gradient(c.createRadialGradient(x, y, 0, x, y, r), colors);
      box(fill, x - r, y - r, r * 2, r * 2);
    }
    function shape(path, fill) {
      c.fillStyle = fill;
      c.beginPath();
      path.forEach(([x, y]) => c.lineTo(x, y));
      c.closePath();
      c.fill();
    }
    function mountain(heights, roughness, fill, trees = 0) {
      const ys = [];
      function ridge(x, y, xx, yy, r) {
        if (xx - x < 2) {
          ys[x] = y;
          return;
        }
        const mx = (x + xx) >> 1,
          my = (y + yy) / 2 + (rand() - 0.5) * r;
        ridge(x, y, mx, my, r * 0.58);
        ridge(mx, my, xx, yy, r * 0.58);
      }
      const n = heights.length - 1;
      for (let i = 0; i < n; i++)
        ridge(Math.floor((i * W) / n), heights[i], Math.floor(((i + 1) * W) / n), heights[i + 1], roughness);
      shape([[0, H], ...ys.map((h, x) => [x, h]), [W, H]], fill);
      if (!trees) return;
      for (let x = 0; x < W; x += 1 + Math.floor(rand() * trees * 0.08)) {
        const h = trees * (0.1 + rand() ** 2),
          base = ys[x] + 6;
        for (let j = 0; j < 4; j++) {
          const w = h * (0.048 + 0.022 * j);
          shape(
            [
              [x, base - h * (1 - 0.18 * j)],
              [x - w, base - h * (0.64 - 0.23 * j)],
              [x + w, base - h * (0.64 - 0.23 * j)],
            ],
            fill
          );
        }
      }
    }
    function birds(x, y, n, ink) {
      c.fillStyle = ink;
      for (let i = 0; i < n; i++) {
        c.save();
        c.translate(x + rand() * 162, y + rand() * 72);
        c.rotate((rand() - 0.5) * 1.2);
        const s = 0.5 + rand();
        c.scale(s, s);
        c.fill(new Path2D('M-12 -4Q-5 -4 0 0Q5 -5 13 -4Q4 -3 0 4Q-4 -1 -12 -4'));
        c.restore();
      }
    }
    function water(start, colors, sun, shine) {
      box(sky(start, H, ...colors), 0, start, W, H);
      for (let i = 0; i < 2400; i++) {
        let x = rand() * W,
          y = start + rand() * (H - start);
        const w = rand() * 40;
        if (i < 980) {
          x = sun + (rand() + rand() + rand() - 1.5) * (38 + (y - start) * 0.92);
          c.globalAlpha = rand() * 0.76;
          box(shine, x, y, w, rand() * 3);
        } else {
          c.globalAlpha = rand() * 0.22;
          box(rand() < 0.5 ? '#fffbd7' : '#353a53', x, y, w, rand() * 1.9);
        }
      }
      c.globalAlpha = 1;
    }
    if (type === 'dawn') {
      box(sky(0, 335, '#6caaa6', '#e0dfb3', '#ffe7b3'));
      haze(632, 144, 402, '#fffbd3', '#fff0a9a8', '#fff3cd00');
      circle(635, 166, 67, '#fffde4');
      mountain([91, 138, 214, 180, 228, 240, 210, 152, 123], 64, sky(150, 280, '#80a599', '#dbe0bc'));
      mountain([108, 168, 202, 236, 256, 274, 259, 204, 145], 52, sky(151, 302, '#578982', '#dde2c2'), 9);
      mountain([170, 211, 253, 284, 299, 285, 247, 231, 209], 35, sky(205, 316, '#367771', '#bbceaa'), 16);
      haze(653, 277, 300, '#ffe9ac8c', '#fff3cd00');
      mountain([184, 234, 269, 308, 344, 333, 320, 291, 235], 35, sky(245, 365, '#16605b', '#88aa84'), 28);
      mountain([241, 273, 319, 340, 362, 368, 367, 338, 302], 24, sky(280, 408, '#114f4c', '#488778'), 43);
      water(368, ['#b2c69d', '#71aca0', '#1e655f'], 620, '#fff0b4');
      mountain([287, 365, 397, 437, 486, 569, 641, 633, 600], 23, '#103f3a', 74);
      mountain([530, 631, 667, 682, 656, 598, 494, 430, 356], 23, '#143d3a', 102);
      mountain([356, 395, 462, 565, 616, 681, 622, 554, 475], 19, '#092e2b', 146);
      birds(290, 75, 5, '#224d44');
      shape(
        [
          [601, 425],
          [669, 425],
          [654, 432],
          [620, 432],
        ],
        '#1b3730'
      );
      box('#221f1b', 639, 412, 4, 13);
      circle(641, 410, 4, '#362a22');
    } else if (type === 'sea') {
      box(sky(0, 352, '#776594', '#ee8375', '#ffcf87'));
      haze(572, 248, 360, '#ffdf99', '#ff996b00');
      circle(572, 248, 86, '#fff1bf');
      mountain([266, 298, 318, 334, 343, 330, 309, 281, 254], 24, sky(236, 340, '#925473', '#dc856d'));
      mountain([337, 330, 347, 358, 353, 336, 339, 325, 290], 18, '#a66470');
      water(349, ['#ffc586', '#e88374', '#8d5576'], 558, '#fff3bb');
      birds(245, 135, 6, '#7a4655');
      shape(
        [
          [410, 423],
          [494, 423],
          [479, 433],
          [423, 433],
        ],
        '#502c47'
      );
      shape(
        [
          [454, 311],
          [454, 415],
          [411, 412],
        ],
        '#fff5cc'
      );
      shape(
        [
          [459, 332],
          [459, 416],
          [491, 418],
        ],
        '#ffdaab'
      );
      box('#623954', 454, 307, 3, 117);
      mountain([373, 453, 541, 622, 660, 641, 586, 493, 386], 54, '#512e4a');
    } else {
      box(sky(0, 406, '#192757', '#3f5399', '#987cc0', '#f9b8a7'));
      haze(540, 238, 400, '#edbcff77', '#8665d011', '#fff0ea00');
      for (let i = 0; i < 840; i++) {
        const x = rand() * W,
          y = rand() * 343,
          r = 0.28 + rand() ** 4 * 1.62;
        circle(x, y, r, '#f3f4ffbf');
        if (i % 45 === 0) {
          box('#fff8', x - 5, y, 10, 0.9);
          box('#fff8', x, y - 5, 0.9, 10);
        }
      }
      c.save();
      c.translate(549, 218);
      c.rotate(-0.36);
      const rings = (front) => {
        for (let i = 0; i < 95; i++) {
          const r = 227 + rand() * 234;
          if (r > 304 && r < 324) continue;
          c.globalAlpha = 0.08 + rand() * 0.45;
          c.lineWidth = rand() * 2 + 0.2;
          c.strokeStyle = r < 304 ? '#ffe1c6' : '#fddafd';
          c.beginPath();
          c.ellipse(0, 0, r, r * 0.14, 0, front ? 0 : pi, front ? pi : pi * 2);
          c.stroke();
        }
        c.globalAlpha = 1;
      };
      rings(false);
      circle(
        0,
        0,
        153,
        gradient(c.createRadialGradient(65, -56, 10, 55, -48, 226), [
          '#ffebc6',
          '#ffbdad',
          '#bd84bb',
          '#574f98',
          '#292d64',
        ])
      );
      c.save();
      c.clip();
      for (let i = 0; i < 175; i++)
        box(rand() < 0.6 ? '#fff0d717' : '#47357512', -160, rand() * 308 - 154, 320, rand() * 3);
      c.restore();
      rings(true);
      c.restore();
      circle(272, 162, 16, sky(145, 178, '#fff1bf', '#ffa7b0', '#775b97'));
      mountain([346, 303, 367, 330, 380, 392, 350, 292, 316], 64, sky(295, 415, '#68518b', '#ed979a'));
      mountain([310, 357, 356, 381, 406, 423, 384, 377, 315], 52, sky(305, 438, '#363768', '#846197'));
      mountain([318, 332, 384, 409, 440, 438, 426, 377, 329], 47, sky(330, 480, '#272452', '#583f79'));
      mountain([347, 392, 444, 484, 520, 469, 454, 409, 344], 39, '#1b1b43');
      mountain([397, 427, 489, 525, 492, 460, 444, 472, 446], 28, '#11132b');
      box('#0c1326', 649, 418, 7, 38);
      circle(653, 413, 6, '#15142a');
      shape(
        [
          [649, 420],
          [660, 423],
          [680, 439],
          [650, 433],
        ],
        '#f68b5c'
      );
    }
    // Subtle scattered flecks keep the sky and silhouettes from looking flat.
    for (let i = 0; i < 32000; i++) box(rand() < 0.6 ? '#fff1' : '#1a153412', rand() * W, rand() * H, 1.2, 1.4);
    return canvas;
  }
  for (const host of document.querySelectorAll('[data-scene]')) {
    const key = host.dataset.scene;
    if (!cache.has(key)) cache.set(key, print(key));
    const src = cache.get(key),
      canvas = src.cloneNode();
    canvas.getContext('2d').drawImage(src, 0, 0);
    canvas.setAttribute('aria-hidden', 'true');
    host.append(canvas);
  }
})();
