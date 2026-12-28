import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addresses, createPhone, splitPages } from '../src/main/phone.js';
import { qrMatrix, qrSvg } from '../src/shared/qr.js';

test('a QR code has its corners, its format and its words', () => {
  const text = 'http://192.168.100.100:47826/#abcdefghijklmnopqrstuv';
  const m = qrMatrix(text, 0);
  assert.equal(m.length, 33);
  const row = (y, from, n) => m[y].slice(from, from + n).map((d) => (d ? 1 : 0)).join('');
  assert.deepEqual([row(0, 0, 8), row(3, 25, 8), row(32, 0, 8)], ['11111110', '01011101', '11111110']);
  // Level M with mask 0, as the standard's table has it.
  assert.equal([0, 1, 2, 3, 4, 5, 7, 8].map((x) => (m[8][x] ? 1 : 0)).join(''), '10101000');
  // The first bytes, read back from the lower right corner: 0100, the length, "h".
  let bits = '';
  for (let y = 32; bits.length < 8; y--) for (const x of [32, 31]) bits += m[y][x] !== ((x + y) % 2 === 0) ? 1 : 0;
  assert.equal(bits, `0100${text.length.toString(2).padStart(8, '0').slice(0, 4)}`);
  assert.throws(() => qrMatrix('x'.repeat(63)), /uzun/);
  assert.match(qrSvg(text), /^<svg/);
});

test('only networks a phone can be on are offered, Wi-Fi first', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  assert.deepEqual(addresses({ Ethernet: v4('10.0.0.5'), 'vEthernet (WSL)': v4('172.20.0.1'), Loopback: v4('127.0.0.1', true), Boş: v4('169.254.3.3'), 'Wi-Fi': v4('192.168.1.7') }).map((a) => a.address), ['192.168.1.7', '10.0.0.5']);
});

test('pages come apart as they were put together', () => {
  assert.deepEqual(splitPages(Buffer.from('aabbb'), '2,3').map(String), ['aa', 'bbb']);
  for (const bad of ['2,2', '', undefined, '5,0', '-1,6', 'x']) assert.throws(() => splitPages(Buffer.from('aabbb'), bad), /eksik/);
});

test('the phone gets the page and Xloer’s files, and sends only with the key', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-phone-'));
  const file = path.join(dir, 'telefon.json');
  const saved = [];
  const make = () =>
    createPhone({
      file,
      src: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src'),
      host: '127.0.0.1',
      look: async (id) => ({ open: id }),
      save: async (id, form, pages) => {
        if (form === 'yok') throw new Error('Bilinmeyen form');
        saved.push([id, form, pages.length]);
        return 'A.pdf';
      },
    });
  const phone = make();
  t.after(async () => {
    await phone.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await phone.resume();
  assert.equal(phone.on(), false);
  await phone.start();
  const [base, key] = phone.links()[0].url.split('/#');
  assert.ok(key.length >= 20);
  const get = async (p, options) => {
    const r = await fetch(base + p, options);
    return [r.status, await r.text()];
  };
  assert.match((await get('/'))[1], /js\/phone\.js/);
  assert.equal((await get('/shared/scan.js'))[0], 200);
  // As typed, without the tidying fetch does.
  const raw = (p) => new Promise((done) => http.get({ host: '127.0.0.1', port: new URL(base).port, path: p }, (r) => (r.resume(), done(r.statusCode))));
  for (const bad of ['/main/main.js', '/renderer/../main/main.js', '/renderer/%2e%2e/main/main.js', '/renderer/..%5cmain%5cmain.js', '/shared/../../package.json', '/renderer/yok.js']) assert.equal(await raw(bad), 404, bad);
  const headers = { 'X-Key': key, 'X-Sizes': '2,3' };
  assert.equal((await get('/api/look'))[0], 403);
  assert.equal(phone.seen(), 'never');
  assert.equal((await get('/api/look', { headers: { 'X-Key': 'yanlış'.normalize('NFD').replace(/[^a-z]/g, '') } }))[0], 403);
  assert.deepEqual(await get('/api/look?open=p1', { headers }), [200, '{"open":"p1"}']);
  assert.equal(phone.seen(), 'now');
  assert.equal((await get('/api/projects/p1/forms/kabul', { method: 'POST', body: 'aabbb' }))[0], 403);
  assert.deepEqual(await get('/api/projects/p1/forms/kabul', { method: 'POST', body: 'aabbb', headers }), [200, '{"name":"A.pdf"}']);
  assert.deepEqual(await get('/api/projects/p1/forms/yok', { method: 'POST', body: 'aabbb', headers }), [400, '{"error":"Bilinmeyen form"}']);
  assert.equal((await get('/api/projects/p1/forms/kabul', { method: 'POST', body: 'aab', headers }))[0], 400);
  assert.deepEqual(saved, [['p1', 'kabul', 2]]);
  // The code stays good over a restart, and no longer once turned off.
  const again = make();
  await again.resume();
  assert.equal(again.links()[0].url.split('/#')[1], key);
  assert.equal(again.seen(), 'before');
  await again.stop();
  assert.equal(fs.existsSync(file), false);
});
