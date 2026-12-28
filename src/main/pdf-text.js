// The text of a PDF, enough to find service codes and standards in an offer.
// Only reads; what it cannot read (scans, locked files) comes back empty.

import zlib from 'node:zlib';

const MAX_STREAM = 32 * 1024 * 1024;
// A step to the right within a line.
const MOVED = '\u0001';

function inflate(bytes) {
  try {
    return zlib.inflateSync(bytes, { maxOutputLength: MAX_STREAM, finishFlush: zlib.constants.Z_SYNC_FLUSH });
  } catch {
    return Buffer.alloc(0);
  }
}

// Objects by number: { head, data } where data is a stream's content.
function readObjects(buf) {
  const s = buf.toString('latin1');
  const objects = new Map();
  const re = /(\d+)\s+\d+\s+obj\b/g;
  for (let m; (m = re.exec(s)); ) {
    const from = re.lastIndex;
    const end = s.indexOf('endobj', from);
    const at = s.indexOf('stream', from);
    if (at < 0 || (end >= 0 && at > end)) {
      objects.set(Number(m[1]), { head: s.slice(from, end < 0 ? undefined : end), data: null });
      if (end >= 0) re.lastIndex = end;
      continue;
    }
    const head = s.slice(from, at);
    const start = at + (s.startsWith('\r\n', at + 6) ? 8 : 7);
    const length = Number(/\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(head)?.[1]);
    let stop = start + length;
    if (!length || !/^\s*endstream/.test(s.slice(stop, stop + 14))) stop = s.indexOf('endstream', start);
    if (stop < 0) break;
    const raw = buf.subarray(start, stop);
    const flate = /\/FlateDecode/.test(head);
    // Pictures and other packed kinds hold no text.
    const skip = /\/Subtype\s*\/Image/.test(head) || /\/(DCT|JPX|CCITTFax|JBIG2|LZW|ASCII85|ASCIIHex|RunLength)Decode/.test(head);
    objects.set(Number(m[1]), { head, data: skip ? Buffer.alloc(0) : flate ? inflate(raw) : raw });
    re.lastIndex = stop;
  }
  for (const { head, data } of [...objects.values()]) {
    if (!data || !/\/Type\s*\/ObjStm/.test(head)) continue;
    const first = Number(/\/First\s+(\d+)/.exec(head)?.[1]);
    const text = data.toString('latin1');
    const index = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < index.length; i += 2) {
      if (!objects.has(index[i])) objects.set(index[i], { head: text.slice(first + index[i + 1], first + (index[i + 3] ?? text.length)), data: null });
    }
  }
  return objects;
}

// The balanced << … >> after a key, or the object it points to.
function dictAt(objects, head, key) {
  const m = new RegExp(`/${key}\\s*(<<|(\\d+)\\s+\\d+\\s+R)`).exec(head ?? '');
  if (!m) return '';
  if (m[2]) return objects.get(Number(m[2]))?.head ?? '';
  const from = m.index + m[0].length - 2;
  let depth = 0;
  for (let i = from; i < head.length - 1; i++) {
    const two = head.slice(i, i + 2);
    if (two === '<<' || two === '>>') {
      depth += two === '<<' ? 1 : -1;
      i++;
      if (!depth) return head.slice(from, i + 1);
    }
  }
  return '';
}
const refs = (text) => [...text.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));
const named = (dict) => new Map([...dict.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)].map((m) => [m[1], Number(m[2])]));

const utf16 = (hex) => Buffer.from(hex.length % 4 ? hex.padStart(4, '0') : hex, 'hex').swap16().toString('utf16le');

// { size, map }: bytes per letter, and the letters.
function readFont(objects, id) {
  const head = objects.get(id)?.head ?? '';
  const font = { size: /\/Type0\b/.test(head) ? 2 : 1, map: new Map() };
  const cmap = objects.get(Number(/\/ToUnicode\s+(\d+)/.exec(head)?.[1]))?.data?.toString('latin1');
  if (!cmap) return font;
  for (const [, block] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, a, b] of block.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi)) font.map.set(parseInt(a, 16), utf16(b));
  }
  for (const [, block] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, a, b, one, list] of block.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>\s*(?:<([\da-f]+)>|\[([^\]]*)\])/gi)) {
      const from = parseInt(a, 16);
      const count = Math.min(parseInt(b, 16) - from, 65535);
      const many = list?.match(/[\da-f]+/gi);
      for (let i = 0; i <= count; i++) {
        if (many) many[i] && font.map.set(from + i, utf16(many[i]));
        else if (one.length <= 4) font.map.set(from + i, String.fromCharCode(parseInt(one, 16) + i));
      }
    }
  }
  return font;
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
const literal = (s) => s.replace(/\\(?:([0-7]{1,3})|(\r?\n)|([\s\S]))/g, (_m, oct, line, c) => (oct ? String.fromCharCode(parseInt(oct, 8) & 255) : line ? '' : (ESCAPES[c] ?? c)));

function decode(raw, font) {
  if (!font) return raw;
  let out = '';
  for (let i = 0; i + font.size <= raw.length; i += font.size) {
    const code = font.size === 2 ? raw.charCodeAt(i) * 256 + raw.charCodeAt(i + 1) : raw.charCodeAt(i);
    out += font.map.get(code) ?? (font.size === 1 ? raw[i] : '');
  }
  return out;
}

const TOKEN = /\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<[\da-fA-F\s]*>|\[|\]|\/[^\s/<>[\]()]+|[-+.\d]+|[A-Za-z'"*]+/g;

function readContent(text, fonts, forms) {
  let out = '';
  let font = null;
  let args = [];
  const show = (t) => (t[0] === '(' ? literal(t.slice(1, -1)) : Buffer.from(t.replace(/[<>\s]/g, ''), 'hex').toString('latin1'));
  for (const [t] of text.matchAll(TOKEN)) {
    if (/^[([\]</\-+.\d]/.test(t)) {
      args.push(t);
      continue;
    }
    if (t === 'Tf') font = fonts.get(args.at(-2)?.slice(1)) ?? null;
    else if (t === 'Tj' || t === 'TJ' || t === "'" || t === '"') {
      if (t === "'" || t === '"') out += '\n';
      // A wide gap inside one line is a space.
      for (const a of args) out += /^[(<]/.test(a) ? decode(show(a), font) : Number(a) < -180 ? ' ' : '';
    } else if (t === 'Td' || t === 'TD') out += Number(args.at(-1)) ? '\n' : MOVED;
    else if (t === 'T*' || t === 'Tm' || t === 'ET') out += '\n';
    else if (t === 'Do') out += forms(args.at(-1)?.slice(1));
    args = [];
  }
  return out;
}

export function pdfText(bytes) {
  const buf = Buffer.from(bytes);
  if (!buf.subarray(0, 1024).includes('%PDF')) return '';
  const objects = readObjects(buf);
  const fonts = new Map();
  const fontsOf = (resources) =>
    new Map(
      [...named(dictAt(objects, resources, 'Font'))].map(([name, id]) => {
        if (!fonts.has(id)) fonts.set(id, readFont(objects, id));
        return [name, fonts.get(id)];
      }),
    );
  const resourcesOf = (head, depth = 0) => {
    const own = dictAt(objects, head, 'Resources');
    const parent = Number(/\/Parent\s+(\d+)/.exec(head)?.[1]);
    return own || (depth < 20 && parent ? resourcesOf(objects.get(parent)?.head ?? '', depth + 1) : '');
  };
  const read = (data, resources, depth) =>
    readContent(data.toString('latin1'), fontsOf(resources), (name) => {
      const form = objects.get(named(dictAt(objects, resources, 'XObject')).get(name));
      return depth < 4 && form?.data && /\/Subtype\s*\/Form/.test(form.head) ? read(form.data, dictAt(objects, form.head, 'Resources') || resources, depth + 1) : '';
    });
  let out = '';
  for (const { head } of objects.values()) {
    if (!/\/Type\s*\/Page\b(?!s)/.test(head)) continue;
    const list = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(head)?.[1] ?? '';
    const ids = refs(list).flatMap((id) => (objects.get(id)?.data ? [id] : refs(objects.get(id)?.head ?? '')));
    out += `${read(Buffer.concat(ids.flatMap((id) => [objects.get(id)?.data ?? Buffer.alloc(0), Buffer.from('\n')])), resourcesOf(head), 0)}\n`;
  }
  // Where every letter is placed on its own, a step is not a space.
  const steps = out.split(MOVED).length - 1;
  out = out.replaceAll(MOVED, steps * 3 > out.length - steps ? '' : ' ');
  return out.replace(/[^\S\n]+/g, ' ').replace(/ ?\n[\n ]*/g, '\n').trim();
}
