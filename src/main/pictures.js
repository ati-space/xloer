// Pictures for a report: read, turned upright and made small enough for Word.

import { nativeImage } from 'electron';
import fsp from 'node:fs/promises';

const MAX_SIDE = 1600;

// What a JPEG's EXIF says of it: { orientation: 1 (upright) to 8, day: when it
// was taken, 'YYYY-MM-DD' or null }.
export function exif(buf) {
  const out = { orientation: 1, day: null };
  if (buf.length < 4 || buf.readUInt16BE(0) !== 0xffd8) return out;
  let p = 2;
  while (p + 4 <= buf.length && buf[p] === 0xff) {
    const marker = buf[p + 1];
    const size = buf.readUInt16BE(p + 2);
    if (marker === 0xda) break;
    if (marker === 0xe1 && buf.toString('latin1', p + 4, p + 10) === 'Exif\0\0') {
      const t = p + 10;
      const end = Math.min(buf.length, p + 2 + size);
      const little = buf.toString('latin1', t, t + 2) === 'II';
      const u16 = (o) => (o + 2 > end ? 0 : little ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (o + 4 > end ? 0 : little ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const each = (ifd, fn) => {
        for (let n = u16(ifd), o = ifd + 2; n > 0 && o + 12 <= end; n--, o += 12) fn(u16(o), o + 8);
      };
      const date = (at) => {
        const m = /^(\d{4}):(\d\d):(\d\d)/.exec(buf.toString('latin1', t + u32(at), Math.min(end, t + u32(at) + 10)));
        return m && m[1] > '1999' ? m.slice(1).join('-') : null;
      };
      each(t + u32(t + 4), (tag, at) => {
        if (tag === 0x0112) out.orientation = u16(at) || 1;
        // Where the time of the shot is kept.
        else if (tag === 0x8769) each(t + u32(at), (inner, a) => inner === 0x9003 && (out.day = date(a)));
      });
      return out;
    }
    p += 2 + size;
  }
  return out;
}

// The day a photo was taken: its own word for it, else the file's time.
export async function photoDay(file) {
  const f = await fsp.open(file);
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(131072), 0, 131072, 0);
    const day = exif(buffer.subarray(0, bytesRead)).day;
    if (day) return day;
    const at = new Date((await f.stat()).mtimeMs);
    return [at.getFullYear(), String(at.getMonth() + 1).padStart(2, '0'), String(at.getDate()).padStart(2, '0')].join('-');
  } finally {
    await f.close();
  }
}

// 90, 180 or 270 degrees clockwise, on 4-byte pixels.
export function turn(px, w, h, degrees) {
  const out = Buffer.allocUnsafe(px.length);
  const [W, H] = degrees === 180 ? [w, h] : [h, w];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const to = degrees === 90 ? x * W + (h - 1 - y) : degrees === 180 ? (h - 1 - y) * W + (w - 1 - x) : (w - 1 - x) * W + y;
      out.writeUInt32LE(px.readUInt32LE((y * w + x) * 4), to * 4);
    }
  }
  return { px: out, w: W, h: H };
}

// The part of a chart inside its white margins, on 4-byte pixels: { x, y,
// width, height }, or null when there is little to cut or nothing drawn.
export function inside(px, w, h) {
  const white = (x, y) => {
    const o = (y * w + x) * 4;
    return px[o + 3] < 8 || (px[o] > 247 && px[o + 1] > 247 && px[o + 2] > 247);
  };
  const row = (y) => { for (let x = 0; x < w; x++) if (!white(x, y)) return true; return false; };
  const column = (x) => { for (let y = 0; y < h; y++) if (!white(x, y)) return true; return false; };
  let [top, bottom, left, right] = [0, h - 1, 0, w - 1];
  while (top < h && !row(top)) top++;
  if (top === h) return null;
  while (!row(bottom)) bottom--;
  while (!column(left)) left++;
  while (!column(right)) right--;
  const edge = Math.round(Math.max(w, h) * 0.01);
  [top, left, bottom, right] = [Math.max(0, top - edge), Math.max(0, left - edge), Math.min(h - 1, bottom + edge), Math.min(w - 1, right + edge)];
  const [width, height] = [right - left + 1, bottom - top + 1];
  return width > w * 0.95 && height > h * 0.95 ? null : { x: left, y: top, width, height };
}

const TURN = { 3: 180, 6: 90, 8: 270 };

// { data, ext, width, height }, or null when it is not a picture we can read.
export async function loadPicture(file) {
  const raw = await fsp.readFile(file);
  let image = nativeImage.createFromBuffer(raw);
  // Others (HEIC, TIFF …) through Windows, where it can show them.
  const read = !image.isEmpty();
  if (!read) image = await nativeImage.createThumbnailFromPath(file, { width: MAX_SIDE, height: MAX_SIDE }).catch(() => null);
  if (!image || image.isEmpty()) return null;
  let { width, height } = image.getSize();
  const png = /\.png$/i.test(file);
  // Charts are saved with wide white margins by some programs.
  const cut = png && read ? inside(image.toBitmap(), width, height) : null;
  if (cut) {
    image = image.crop(cut);
    ({ width, height } = image.getSize());
  }
  const degrees = read ? TURN[exif(raw).orientation] : 0;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  if (scale === 1 && !degrees && !cut && (png || /\.jpe?g$/i.test(file))) return { data: raw, ext: png ? 'png' : 'jpeg', width, height };
  if (scale < 1) {
    image = image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' });
    ({ width, height } = image.getSize());
  }
  if (degrees) {
    const t = turn(image.toBitmap(), width, height, degrees);
    [width, height] = [t.w, t.h];
    image = nativeImage.createFromBitmap(t.px, { width, height });
  }
  // Charts stay sharp as PNG, photos small as JPEG.
  return png ? { data: image.toPNG(), ext: 'png', width, height } : { data: image.toJPEG(86), ext: 'jpeg', width, height };
}
