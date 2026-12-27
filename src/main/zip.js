// Reads and writes the zip a .docx file is. Entries keep their order.

import zlib from 'node:zlib';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
// A template is far smaller; this only stops a file made to blow up.
const MAX_ENTRY = 300 * 1024 * 1024;

// Map of name -> Buffer.
export function readZip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Şablon bir Word (.docx) dosyası değil');
  const out = new Map();
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(p) !== CENTRAL) throw new Error('Şablon dosyası bozuk');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLength);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('Şablon dosyası desteklenmeyen biçimde sıkıştırılmış');
    if (!name.endsWith('/')) out.set(name, method ? zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY }) : Buffer.from(data));
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

export function writeZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const raw = Buffer.from(value);
    const packed = zlib.deflateRawSync(raw);
    const method = packed.length < raw.length ? 8 : 0;
    const data = method ? packed : raw;
    const file = Buffer.from(name, 'utf8');
    // Version, UTF-8 names, method, time and date (1 January 1980).
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x0800, 2);
    head.writeUInt16LE(method, 4);
    head.writeUInt16LE(0x21, 8);
    head.writeUInt32LE(zlib.crc32(raw), 10);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(file.length, 22);
    const sign = Buffer.alloc(4);
    sign.writeUInt32LE(LOCAL);
    parts.push(sign, head, file, data);
    const c = Buffer.alloc(6);
    c.writeUInt32LE(CENTRAL);
    c.writeUInt16LE(20, 4);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(c, head, tail, file);
    offset += 30 + file.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
