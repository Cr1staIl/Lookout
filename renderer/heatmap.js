// Теплова карта ресурсів за рельєфом карти Rust+.
// Карта Rust+ — це знімок місцевості: сніг, пустеля, трава/ліс, скелі, вода.
// Руда в Rust спавниться біля скель і гір; метал частіше в снігу, сірка — в пустелі,
// камінь — усюди на скелях, дерева — в лісі. Тож ми рахуємо ймовірність
// по кольору й рельєфу карти. Це оцінка, а не точні позиції нод.
(function () {
  const N = 256;

  function classify(data) {
    const cls = { rock: new Float32Array(N * N), snow: new Float32Array(N * N), sand: new Float32Array(N * N), forest: new Float32Array(N * N), water: new Uint8Array(N * N), bright: new Float32Array(N * N) };
    for (let i = 0; i < N * N; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max ? (max - min) / max : 0;
      const br = max / 255;
      cls.bright[i] = (r + g + b) / 765;
      if (b > r + 12 && b >= g - 8 && br < 0.9) { cls.water[i] = 1; continue; }
      if (br > 0.78 && sat < 0.14) { cls.snow[i] = 1; continue; }
      if (r >= g && g > b && sat > 0.18 && sat < 0.55 && br > 0.5) { cls.sand[i] = 1; continue; }
      if (g > r && g >= b - 5 && sat > 0.14) { cls.forest[i] = br < 0.42 ? 1 : 0.45; continue; }
      if (sat < 0.24 && br > 0.2 && br < 0.78) cls.rock[i] = 1;
    }
    return cls;
  }

  // Різкі перепади яскравості — схили й скелі
  function cliffs(bright, water) {
    const out = new Float32Array(N * N);
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      if (water[i]) continue;
      const gx = bright[i + 1] - bright[i - 1];
      const gy = bright[i + N] - bright[i - N];
      out[i] = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 6);
    }
    return out;
  }

  function blur(src, r) {
    const tmp = new Float32Array(N * N);
    const out = new Float32Array(N * N);
    const w = 2 * r + 1;
    for (let y = 0; y < N; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[y * N + Math.min(N - 1, Math.max(0, x))];
      for (let x = 0; x < N; x++) {
        tmp[y * N + x] = acc / w;
        acc += src[y * N + Math.min(N - 1, x + r + 1)] - src[y * N + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < N; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(N - 1, Math.max(0, y)) * N + x];
      for (let y = 0; y < N; y++) {
        out[y * N + x] = acc / w;
        acc += tmp[Math.min(N - 1, y + r + 1) * N + x] - tmp[Math.max(0, y - r) * N + x];
      }
    }
    return out;
  }

  function normalize(arr, water) {
    const vals = [];
    for (let i = 0; i < arr.length; i += 3) if (!water[i] && arr[i] > 0) vals.push(arr[i]);
    vals.sort((a, b) => a - b);
    const hi = vals[Math.floor(vals.length * 0.98)] || 1;
    for (let i = 0; i < arr.length; i++) arr[i] = water[i] ? 0 : Math.min(1, arr[i] / hi);
    return arr;
  }

  function compute(img) {
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, N, N);
    const { data } = ctx.getImageData(0, 0, N, N);
    const k = classify(data);
    const cl = cliffs(k.bright, k.water);
    const rockish = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) rockish[i] = Math.min(1, k.rock[i] * 0.7 + cl[i]);
    const snowNear = blur(k.snow, 10);
    const sandNear = blur(k.sand, 10);
    const rockB = blur(rockish, 3);
    const forestB = blur(k.forest, 3);
    const res = { metal: new Float32Array(N * N), sulfur: new Float32Array(N * N), stone: new Float32Array(N * N), wood: new Float32Array(N * N) };
    for (let i = 0; i < N * N; i++) {
      res.stone[i] = rockB[i];
      res.metal[i] = rockB[i] * (0.35 + snowNear[i] * 1.6);
      res.sulfur[i] = rockB[i] * (0.35 + sandNear[i] * 1.6);
      res.wood[i] = forestB[i];
    }
    for (const key of Object.keys(res)) res[key] = normalize(blur(res[key], 2), k.water);
    return res;
  }

  // Колірна шкала: прозорий → зелений → жовтий → червоний
  function ramp(v) {
    if (v < 0.18) return [0, 0, 0, 0];
    const t = (v - 0.18) / 0.82;
    const r = Math.round(t < 0.5 ? 80 + t * 2 * 175 : 255);
    const g = Math.round(t < 0.5 ? 220 : 220 - (t - 0.5) * 2 * 180);
    const b = 40;
    return [r, g, b, Math.round(90 + t * 140)];
  }

  function paint(canvas, field) {
    canvas.width = N;
    canvas.height = N;
    const ctx = canvas.getContext('2d');
    const out = ctx.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const [r, g, b, a] = ramp(field[i]);
      out.data[i * 4] = r;
      out.data[i * 4 + 1] = g;
      out.data[i * 4 + 2] = b;
      out.data[i * 4 + 3] = a;
    }
    ctx.putImageData(out, 0, 0);
  }

  window.LookoutHeat = { compute, paint };
}());
