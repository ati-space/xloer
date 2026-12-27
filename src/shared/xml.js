// A small XML tree for editing Word parts: what is not touched is written back
// as it was. A node is { n: name, a: its attributes as written, c: children };
// text (still escaped), comments and declarations are plain strings.

export function parseXml(xml) {
  const root = { n: '', a: '', c: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/g;
  let at = 0;
  for (const m of xml.matchAll(re)) {
    if (m.index !== at) break;
    at += m[0].length;
    const top = stack.at(-1);
    if (!m[2]) top.c.push(m[0]);
    else if (m[1]) {
      if (top.n !== m[2] || stack.length < 2) throw new Error('Şablonun XML yapısı bozuk');
      stack.pop();
    } else {
      const node = { n: m[2], a: m[3], c: [] };
      top.c.push(node);
      if (!m[4]) stack.push(node);
    }
  }
  if (at !== xml.length || stack.length !== 1) throw new Error('Şablonun XML yapısı bozuk');
  return root;
}

export function writeXml(node) {
  if (typeof node === 'string') return node;
  const inner = node.c.map(writeXml).join('');
  if (!node.n) return inner;
  return inner ? `<${node.n}${node.a}>${inner}</${node.n}>` : `<${node.n}${node.a}/>`;
}

export const escapeXml = (s) =>
  String(s)
    // Characters XML 1.0 has no way to write.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_m, hex, dec, name) => (name ? NAMED[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))));

export const kids = (node, name) => node.c.filter((x) => x.n === name);
export const kid = (node, name) => node.c.find((x) => x.n === name) ?? null;

// Every descendant of that name, outer ones first.
export function all(node, name, out = []) {
  for (const x of node.c) {
    if (typeof x === 'string') continue;
    if (x.n === name) out.push(x);
    all(x, name, out);
  }
  return out;
}
