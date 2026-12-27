// A PDF of scanned pages: one JPEG to an A4 page, lying or standing as it is.

const A4 = [595.28, 841.89];

// Width and height as the JPEG itself says, or null when it is none.
export function jpegSize(b) {
  if (b?.[0] !== 0xff || b[1] !== 0xd8) return null;
  let p = 2;
  while (p + 9 < b.length && b[p] === 0xff) {
    const m = b[p + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[p + 5] << 8) | b[p + 6], width: (b[p + 7] << 8) | b[p + 8], colours: b[p + 9] };
    p += 2 + ((b[p + 2] << 8) | b[p + 3]);
  }
  return null;
}

// jpegs: Uint8Array each. Returns the file's bytes.
export function makePdf(jpegs) {
  if (!jpegs.length) throw new Error('PDF için sayfa yok');
  const parts = [];
  const starts = [];
  let length = 0;
  const add = (x) => {
    const bytes = typeof x === 'string' ? Uint8Array.from(x, (c) => c.charCodeAt(0)) : x;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (n, ...body) => {
    starts[n] = length;
    add(`${n} 0 obj\n`);
    body.forEach(add);
    add('\nendobj\n');
  };
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${jpegs.length} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  jpegs.forEach((data, i) => {
    const size = jpegSize(data);
    if (!size) throw new Error('Sayfa resmi okunamadı');
    const n = 3 + i * 3;
    const [W, H] = size.width > size.height ? [A4[1], A4[0]] : A4;
    const scale = Math.min(W / size.width, H / size.height);
    const [w, h] = [size.width * scale, size.height * scale];
    const draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((W - w) / 2).toFixed(2)} ${((H - h) / 2).toFixed(2)} cm /P Do Q`;
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    object(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /${size.colours === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`, data, '\nendstream');
  });
  const at = length;
  add(`xref\n0 ${starts.length}\n0000000000 65535 f \n${starts.slice(1).map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${starts.length} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let p = 0;
  for (const x of parts) {
    out.set(x, p);
    p += x.length;
  }
  return out;
}
