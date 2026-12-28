// Puts several PDFs after one another as they are: each one's own page tree goes
// under a new one, so that pages keep what they inherit. Outlines and form
// fields of the originals are not carried over; what is seen is.

import zlib from 'node:zlib';

const REF = /\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\))*\)|<[\da-fA-F\s]*>|(\d+)\s+\d+\s+R(?![A-Za-z])/g;

// { objects: number -> { head, raw }, root } with raw a stream's bytes as stored.
function parse(buf) {
  const s = buf.toString('latin1');
  if (!s.slice(0, 1024).includes('%PDF-')) throw new Error('PDF değil');
  const found = new Map();
  const at = new Map();
  // Of an object written more than once, the last one counts.
  const keep = (n, o, pos) => {
    if (!(at.get(n) > pos)) {
      found.set(n, o);
      at.set(n, pos);
    }
  };
  const lengths = [];
  const packs = [];
  let root = null;
  let rootAt = -1;
  const rootIn = (text, pos) => {
    if (/\/Encrypt\b/.test(text)) throw new Error('parolalı PDF birleştirilemiyor');
    const m = /\/Root\s+(\d+)\s+\d+\s+R/.exec(text);
    if (m && pos > rootAt) [root, rootAt] = [Number(m[1]), pos];
  };
  const next = /(?:^|[^\d])(\d+)\s+\d+\s+obj\b|\btrailer\b/g;
  const body = />>\s*stream\r?\n|\bendobj\b/g;
  for (let m; (m = next.exec(s)); ) {
    const from = next.lastIndex;
    if (!m[1]) {
      rootIn(s.slice(from, s.indexOf('startxref', from) + 1 || undefined), from);
      continue;
    }
    const n = Number(m[1]);
    body.lastIndex = from;
    const b = body.exec(s);
    if (!b) break;
    if (b[0] === 'endobj') {
      keep(n, { head: s.slice(from, b.index).trim(), raw: null }, from);
      next.lastIndex = body.lastIndex;
      continue;
    }
    const head = s.slice(from, b.index + 2).trim();
    const start = body.lastIndex;
    const direct = /\/Length\s+(\d+)(\s+\d+\s+R)?/.exec(head);
    const ends = (stop) => /^\s*endstream/.test(s.slice(stop, stop + 13));
    let stop = start + Number(direct?.[1] ?? NaN);
    let sure = !!direct && !direct[2] && ends(stop);
    if (!sure) stop = s.indexOf('endstream', start);
    if (stop < 0) break;
    const o = { head, raw: buf.subarray(start, stop) };
    if (!sure && direct?.[2]) lengths.push({ o, start, of: Number(direct[1]), ends });
    if (/\/Type\s*\/XRef\b/.test(head)) rootIn(head, from);
    else if (/\/Type\s*\/ObjStm\b/.test(head)) packs.push({ o, pos: from });
    else keep(n, o, from);
    next.lastIndex = stop;
  }
  // A length kept in an object of its own, which may come after the stream.
  for (const { o, start, of, ends } of lengths) {
    const stop = start + Number(found.get(of)?.head);
    if (ends(stop)) o.raw = buf.subarray(start, stop);
  }
  for (const { o, pos } of packs) {
    const data = /\/FlateDecode/.test(o.head) ? zlib.inflateSync(o.raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH }) : o.raw;
    const text = data.toString('latin1');
    const first = Number(/\/First\s+(\d+)/.exec(o.head)?.[1]);
    const index = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < index.length; i += 2) keep(index[i], { head: text.slice(first + index[i + 1], first + (index[i + 3] ?? text.length)).trim(), raw: null }, pos);
  }
  return { objects: found, root };
}

// files: a Buffer each. Returns the new file's bytes and its number of pages.
export function mergePdfs(files) {
  // 1: catalogue, 2: the page tree over all.
  const out = [null, null, null];
  const kids = [];
  let pages = 0;
  for (const file of files) {
    const { objects, root } = parse(file);
    const top = Number(/\/Pages\s+(\d+)\s+\d+\s+R/.exec(objects.get(root)?.head ?? '')?.[1]);
    const tree = objects.get(top);
    const counted = /\/Count\s+(\d+)(\s+\d+\s+R)?/.exec(tree?.head ?? '');
    const count = Number(counted?.[2] ? objects.get(Number(counted[1]))?.head : counted?.[1]);
    if (!tree || !count) throw new Error('PDF’in sayfaları okunamadı');
    pages += count;
    const numbers = new Map();
    const todo = [];
    // Only what the pages lead to is taken.
    const numberOf = (n) => {
      if (!numbers.has(n)) {
        numbers.set(n, out.length);
        out.push(null);
        todo.push(n);
      }
      return numbers.get(n);
    };
    kids.push(numberOf(top));
    for (let n; (n = todo.pop()) != null; ) {
      const o = objects.get(n) ?? { head: 'null', raw: null };
      let head = o.head.replace(REF, (all, ref) => (ref ? numberOf(Number(ref)) + ' 0 R' : all));
      if (n === top) head = head.replace(/\/Parent\s+\d+\s+\d+\s+R/, '').replace('<<', '<</Parent 2 0 R ');
      if (o.raw) head = head.replace(/\/Length\s+\d+(\s+\d+\s+R)?/, '/Length ' + o.raw.length);
      out[numbers.get(n)] = { head, raw: o.raw };
    }
  }
  if (!kids.length) throw new Error('Birleştirilecek PDF yok');
  out[1] = { head: '<</Type/Catalog/Pages 2 0 R>>', raw: null };
  out[2] = { head: '<</Type/Pages/Count ' + pages + '/Kids[' + kids.map((k) => k + ' 0 R').join(' ') + ']>>', raw: null };
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let length = parts[0].length;
  const add = (b) => {
    parts.push(b);
    length += b.length;
  };
  const starts = [];
  for (let n = 1; n < out.length; n++) {
    starts[n] = length;
    add(Buffer.from(n + ' 0 obj\n' + out[n].head + '\n', 'latin1'));
    if (out[n].raw) {
      add(Buffer.from('stream\n', 'latin1'));
      add(out[n].raw);
      add(Buffer.from('\nendstream\n', 'latin1'));
    }
    add(Buffer.from('endobj\n', 'latin1'));
  }
  const table = starts.slice(1).map((x) => String(x).padStart(10, '0') + ' 00000 n \n');
  add(Buffer.from('xref\n0 ' + out.length + '\n0000000000 65535 f \n' + table.join('') + 'trailer\n<</Size ' + out.length + '/Root 1 0 R>>\nstartxref\n' + length + '\n%%EOF\n', 'latin1'));
  return { bytes: Buffer.concat(parts), pages };
}
