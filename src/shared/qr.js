// A QR code of a short address (up to 62 bytes): always version 4, level M.

const SIZE = 33;
const DATA = 64;
const BLOCK = 32;
const EC = 18;

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// Reed-Solomon check bytes.
function check(data) {
  let gen = [1];
  for (let i = 0; i < EC; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, k) => {
      next[k] ^= g;
      next[k + 1] ^= mul(g, EXP[i]);
    });
    gen = next;
  }
  const rest = [...data, ...new Array(EC).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rest[i];
    if (f) gen.forEach((g, k) => (rest[i + k] ^= mul(g, f)));
  }
  return rest.slice(data.length);
}

function codewords(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > DATA - 2) throw new Error('Karekod için adres çok uzun');
  let bits = `0100${bytes.length.toString(2).padStart(8, '0')}${bytes.map((b) => b.toString(2).padStart(8, '0')).join('')}0000`;
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 0x11 : 0xec);
  const blocks = [data.slice(0, BLOCK), data.slice(BLOCK)];
  const checks = blocks.map(check);
  const out = [];
  for (let i = 0; i < BLOCK; i++) for (const b of blocks) out.push(b[i]);
  for (let i = 0; i < EC; i++) for (const c of checks) out.push(c[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// How hard a pattern is to read: long runs, blocks, false corners, too dark.
function penalty(m) {
  let score = 0;
  let dark = 0;
  for (const at of [(a, b) => m[a][b], (a, b) => m[b][a]]) {
    for (let a = 0; a < SIZE; a++) {
      let line = '';
      for (let b = 0; b < SIZE; b++) line += at(a, b) ? 1 : 0;
      for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
      for (let b = 0; b + 11 <= SIZE; b++) if (['10111010000', '00001011101'].includes(line.slice(b, b + 11))) score += 40;
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3;
    }
  }
  return score + Math.floor(Math.abs((dark * 20) / (SIZE * SIZE) - 10)) * 10;
}

// Rows of true (dark) and false. mask: a fixed one, for tests.
export function qrMatrix(text, mask = null) {
  const m = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const fixed = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    m[y][x] = dark;
    fixed[y][x] = true;
  };
  for (let i = 0; i < SIZE; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) set(cx + dx, cy + dy, ![2, 4].includes(Math.max(Math.abs(dx), Math.abs(dy))));
  }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(26 + dx, 26 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  const format = (n) => {
    // Level M is 00, so only the mask's number is left.
    let rest = n;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
    const bits = ((n << 10) | rest) ^ 0x5412;
    const bit = (i) => ((bits >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, bit(i));
    set(8, SIZE - 8, true);
  };
  format(0);
  const words = codewords(text);
  let i = 0;
  let up = true;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < SIZE; k++) {
      const y = up ? SIZE - 1 - k : k;
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue;
        m[y][x] = i < words.length * 8 && ((words[i >> 3] >> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
    up = !up;
  }
  const flip = (n) => {
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!fixed[y][x] && MASKS[n](x, y)) m[y][x] = !m[y][x];
  };
  let best = mask;
  if (best == null) {
    let least = Infinity;
    for (let n = 0; n < 8; n++) {
      flip(n);
      format(n);
      const p = penalty(m);
      if (p < least) [least, best] = [p, n];
      flip(n);
    }
  }
  flip(best);
  format(best);
  return m;
}

// Always dark on white, whatever the theme: phones need it.
export function qrSvg(text) {
  const path = qrMatrix(text)
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')))
    .join('');
  return `<svg viewBox="0 0 ${SIZE + 8} ${SIZE + 8}" shape-rendering="crispEdges" role="img" aria-label="Karekod"><path fill="#fff" d="M0 0h${SIZE + 8}v${SIZE + 8}H0z"/><path fill="#000" d="${path}"/></svg>`;
}
