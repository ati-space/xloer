// A photo of a paper form made to look scanned: the page is found, pulled
// straight and its background whitened. Works on plain RGBA pixels.

const luma = (px, i) => (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;

export const FULL_PAGE = [[0, 0], [1, 0], [1, 1], [0, 1]];

// The level that best parts dark from bright (Otsu).
function threshold(values) {
  const count = new Array(256).fill(0);
  for (const v of values) count[v]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * count[i];
  let below = 0;
  let sumBelow = 0;
  let best = -1;
  let at = 127;
  for (let i = 0; i < 256; i++) {
    below += count[i];
    const above = values.length - below;
    if (!below || !above) continue;
    sumBelow += i * count[i];
    const gap = sumBelow / below - (sum - sumBelow) / above;
    const score = below * above * gap * gap;
    if (score > best) [best, at] = [score, i];
  }
  return at;
}

const quadArea = (q) => Math.abs(q.reduce((s, [x, y], i) => s + x * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * y, 0)) / 2;

// The page's corners as fractions of the picture, clockwise from the top left;
// the whole picture when no bright sheet stands out in it.
export function detectPage(px, w, h) {
  const step = Math.max(1, Math.max(w, h) / 320);
  const W = Math.floor(w / step);
  const H = Math.floor(h / step);
  if (W < 8 || H < 8) return FULL_PAGE;
  const grey = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) grey[y * W + x] = luma(px, (Math.floor((y + 0.5) * step) * w + Math.floor((x + 0.5) * step)) * 4);
  const level = threshold(grey);
  // The largest bright area.
  const seen = new Uint8Array(W * H);
  let page = [];
  for (let start = 0; start < grey.length; start++) {
    if (seen[start] || grey[start] <= level) continue;
    const area = [start];
    seen[start] = 1;
    for (let k = 0; k < area.length; k++) {
      const i = area[k];
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= grey.length || seen[j] || grey[j] <= level) continue;
        seen[j] = 1;
        area.push(j);
      }
    }
    if (area.length > page.length) page = area;
  }
  if (page.length < W * H * 0.15) return FULL_PAGE;
  const far = (score) => {
    let best = -Infinity;
    let at = 0;
    for (const i of page) {
      const s = score(i % W, Math.floor(i / W));
      if (s > best) [best, at] = [s, i];
    }
    return [at % W, Math.floor(at / W)];
  };
  const q = [far((x, y) => -x - y), far((x, y) => x - y), far((x, y) => x + y), far((x, y) => y - x)];
  const area = quadArea(q);
  // Not a sheet: too small, or its corners do not hold what was found.
  if (area < W * H * 0.15 || page.length < area * 0.6 || page.length > area * 1.25) return FULL_PAGE;
  return q.map(([x, y], i) => [(x + (i === 1 || i === 2 ? 1 : 0)) / W, (y + (i > 1 ? 1 : 0)) / H]);
}

const A4 = Math.SQRT2;

// The size of the straightened page. Near A4's shape it is made A4's.
export function pageSize(corners, w, h, longSide = 2200) {
  const p = corners.map(([x, y]) => [x * w, y * h]);
  const d = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
  const wide = Math.max(1, (d(0, 1) + d(3, 2)) / 2);
  const high = Math.max(1, (d(0, 3) + d(1, 2)) / 2);
  let ratio = Math.max(wide, high) / Math.min(wide, high);
  if (Math.abs(ratio - A4) < 0.22) ratio = A4;
  const long = Math.round(Math.min(longSide, Math.max(wide, high) * 1.2));
  const short = Math.max(1, Math.round(long / ratio));
  return wide > high ? { width: long, height: short } : { width: short, height: long };
}

// The four-cornered area pulled into a W × H picture.
export function straighten(px, w, h, corners, W, H) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners.map(([x, y]) => [x * (w - 1), y * (h - 1)]);
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / den;
  const k = (dx1 * sy - sx * dy1) / den;
  const [a, b, d, e] = [x1 - x0 + g * x1, x3 - x0 + k * x3, y1 - y0 + g * y1, y3 - y0 + k * y3];
  const out = new Uint8ClampedArray(W * H * 4);
  for (let row = 0; row < H; row++) {
    const v = H > 1 ? row / (H - 1) : 0;
    for (let col = 0; col < W; col++) {
      const u = W > 1 ? col / (W - 1) : 0;
      const z = g * u + k * v + 1;
      const x = Math.min(w - 1, Math.max(0, (a * u + b * v + x0) / z));
      const y = Math.min(h - 1, Math.max(0, (d * u + e * v + y0) / z));
      const xi = Math.min(w - 2 < 0 ? 0 : w - 2, Math.floor(x));
      const yi = Math.min(h - 2 < 0 ? 0 : h - 2, Math.floor(y));
      const fx = x - xi;
      const fy = y - yi;
      const i = (yi * w + xi) * 4;
      const right = w > 1 ? 4 : 0;
      const down = h > 1 ? w * 4 : 0;
      const o = (row * W + col) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = (px[i + c] * (1 - fx) + px[i + right + c] * fx) * (1 - fy) + (px[i + down + c] * (1 - fx) + px[i + down + right + c] * fx) * fy;
      out[o + 3] = 255;
    }
  }
  return out;
}

// Evens out light and shadow: the paper turns white, ink and stamps stay.
export function whiten(px, w, h) {
  const cell = Math.max(8, Math.round(Math.max(w, h) / 48));
  const W = Math.ceil(w / cell);
  const H = Math.ceil(h / cell);
  const paper = new Float32Array(W * H);
  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      const values = [];
      for (let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y += 2) for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += 2) values.push(luma(px, (y * w + x) * 4));
      values.sort((a, b) => a - b);
      paper[cy * W + cx] = values[Math.floor(values.length * 0.85)] ?? 255;
    }
  }
  // A cell full of ink takes the brightness of the paper around it.
  const level = new Float32Array(W * H);
  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      const near = [];
      for (let y = Math.max(0, cy - 2); y <= Math.min(H - 1, cy + 2); y++) for (let x = Math.max(0, cx - 2); x <= Math.min(W - 1, cx + 2); x++) near.push(paper[y * W + x]);
      near.sort((a, b) => a - b);
      level[cy * W + cx] = Math.max(40, near[Math.floor(near.length * 0.7)]);
    }
  }
  const out = new Uint8ClampedArray(px.length);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(H - 1, Math.max(0, (y + 0.5) / cell - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(H - 1, y0 + 1);
    for (let x = 0; x < w; x++) {
      const gx = Math.min(W - 1, Math.max(0, (x + 0.5) / cell - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(W - 1, x0 + 1);
      const fx = gx - x0;
      const fy = gy - y0;
      const bg = (level[y0 * W + x0] * (1 - fx) + level[y0 * W + x1] * fx) * (1 - fy) + (level[y1 * W + x0] * (1 - fx) + level[y1 * W + x1] * fx) * fy;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = ((px[i + c] / bg - 0.18) / 0.72) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}
