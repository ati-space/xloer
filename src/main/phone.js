// The phone as the camera of this computer: a small page for phones on the same
// network, opened with a QR code. What is photographed there is kept here, in
// the project's folder; nothing goes through the internet. Off until it is
// turned on, and only answers those who hold the code's key.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const PORT = 47826;
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_PAGES = 60;
// The page asks every three seconds while it is on the phone's screen.
const SEEN_MS = 8000;
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
// Networks inside this computer; no phone is on them.
const INNER = /vethernet|vmware|virtualbox|hyper-v|wsl|docker|tailscale|zerotier|bluetooth|loopback/i;

// This computer's addresses on the networks around it, Wi-Fi first.
export function addresses(interfaces = os.networkInterfaces()) {
  return Object.entries(interfaces)
    .flatMap(([name, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => ({ name, address: a.address })))
    .filter((a) => !INNER.test(a.name))
    .sort((a, b) => /wi-?fi|wlan|kablosuz/i.test(b.name) - /wi-?fi|wlan|kablosuz/i.test(a.name));
}

// sizes: the pages' lengths, in the order they follow each other in body.
export function splitPages(body, sizes) {
  const list = String(sizes ?? '').split(',').map(Number);
  if (!list.length || list.length > MAX_PAGES || list.some((n) => !Number.isInteger(n) || n <= 0) || list.reduce((a, b) => a + b, 0) !== body.length) throw new Error('Sayfalar eksik geldi');
  let at = 0;
  return list.map((n) => body.subarray(at, (at += n)));
}

// file: where the key is kept. src: the folder with renderer and shared.
// look(id): what the phone shows, with that project open. save(id, form, pages): keeps a form.
// host: only for tests, to stay on this computer.
export function createPhone({ file, src, look, save, host = null }) {
  let kept = null;
  let server = null;
  let seenAt = 0;

  const same = (given) => {
    const hash = (s) => createHash('sha256').update(String(s)).digest();
    return timingSafeEqual(hash(given), hash(kept.key));
  };
  const store = () => fsp.writeFile(file, JSON.stringify(kept));

  async function answer(req, res) {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(body);
    };
    const { pathname, searchParams } = new URL(req.url, 'http://x');
    if (pathname.startsWith('/api/')) {
      if (!same(req.headers['x-key'])) return send(403, JSON.stringify({ error: 'Karekodu yeniden okut' }));
      seenAt = Date.now();
      // From now on the code need not be shown again.
      if (!kept.paired) {
        kept.paired = true;
        await store();
      }
      if (req.method === 'GET' && pathname === '/api/look') return send(200, JSON.stringify(await look(searchParams.get('open'))));
      const m = /^\/api\/projects\/([\w-]+)\/forms\/(\w+)$/.exec(pathname);
      if (req.method !== 'POST' || !m) return send(404, '{}');
      if (!(Number(req.headers['content-length']) <= MAX_BYTES)) return send(413, JSON.stringify({ error: 'Resimler çok büyük' }));
      const parts = [];
      let length = 0;
      for await (const part of req) {
        if ((length += part.length) > MAX_BYTES) return req.destroy();
        parts.push(part);
      }
      try {
        return send(200, JSON.stringify({ name: await save(m[1], m[2], splitPages(Buffer.concat(parts), req.headers['x-sizes'])) }));
      } catch (err) {
        return send(400, JSON.stringify({ error: err.message }));
      }
    }
    // The page itself: Xloer's own files, nothing else of this computer.
    if (req.method !== 'GET') return send(405, '{}');
    const name = pathname === '/' ? '/renderer/phone.html' : decodeURIComponent(pathname);
    const type = TYPES[path.extname(name)];
    const full = path.join(src, name);
    const inside = ['renderer', 'shared'].some((d) => full.startsWith(path.join(src, d) + path.sep));
    if (!type || !inside) return send(404, '');
    try {
      send(200, await fsp.readFile(full), type);
    } catch {
      send(404, '');
    }
  }

  function listen(port) {
    return new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => answer(req, res).catch(() => res.destroy()));
      s.once('error', reject);
      s.listen(port, host ?? '0.0.0.0', () => resolve(s));
    });
  }

  async function read() {
    if (kept) return;
    try {
      const k = JSON.parse(await fsp.readFile(file, 'utf8'));
      if (typeof k.key === 'string' && k.key.length >= 20) kept = k;
    } catch {}
  }

  const self = {
    on: () => !!server,
    // 'now': its page is open on a phone; 'before': a phone has read the code.
    seen: () => (!server ? 'never' : Date.now() - seenAt < SEEN_MS ? 'now' : kept.paired ? 'before' : 'never'),
    // Turned on once, it is on again whenever Xloer opens.
    async resume() {
      await read();
      if (kept) await self.start();
    },
    async start() {
      if (server) return;
      await read();
      kept ??= { key: randomBytes(16).toString('base64url'), port: PORT };
      // The port stays the same, so that the page kept on the phone still opens.
      for (let port = kept.port; !server; port++) {
        try {
          server = await listen(port);
          kept.port = port;
        } catch (err) {
          if (err.code !== 'EADDRINUSE' || port > kept.port + 9) throw new Error('Telefon bağlantısı açılamadı', { cause: err });
        }
      }
      await store();
    },
    // Off, and the key is no longer good: a phone must read the code again.
    async stop() {
      server?.close();
      server?.closeAllConnections();
      server = null;
      kept = null;
      seenAt = 0;
      await fsp.rm(file, { force: true });
    },
    links: () => (server ? (host ? [{ name: host, address: host }] : addresses()).map((a) => ({ name: a.name, url: `http://${a.address}:${kept.port}/#${kept.key}` })) : []),
  };
  return self;
}
