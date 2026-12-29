import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { customerFrom, daysText, invoiceRows, knownCustomers, projectCustomer, reportInfo, systemName, titleFacts } from '../src/shared/project-facts.js';
import { FORMS, formOf } from '../src/shared/projects.js';
import { jpegSize, makePdf } from '../src/shared/pdf.js';
import { FULL_PAGE, detectPage, pageSize, straighten, whiten } from '../src/shared/scan.js';
import { dispatch, emptyState, normalizeState } from '../src/shared/store.js';
import { placeThere, sendFolder } from '../src/main/transfer.js';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-facts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a title gives the offer, the request and the customer', () => {
  assert.deepEqual(titleFacts('P26-0001-0002-ACM BOX Pil Testi (TEST260101ACM01REV1)'), { code: 'P26-0001-0002', title: 'ACM BOX Pil Testi', ref: 'TEST260101ACM01REV1', customer: 'ACM' });
  assert.equal(customerFrom('ACME BEYAZ Titreşim Testi', '', ['ACME BEYAZ', 'ACME', '']), 'ACME BEYAZ');
  assert.equal(titleFacts('P26-0001-0002 ACME').customer, 'ACME');
  assert.equal(daysText(['2026-10-09', '2026-10-12']), '09.10.2026 – 12.10.2026');
  assert.equal(daysText(['2026-10-09', '2026-10-09']), '09.10.2026');
  const info = reportInfo({ name: 'P26-0001-0002-ACME Testi', info: { customer: 'Acme A.Ş.', orderNo: '', tested: '' } }, null);
  assert.deepEqual(info, { customer: 'Acme A.Ş.', orderNo: 'P26-0001-0002', tested: '' });
});

test('an invoice made from a project has its tests on their machines, once', () => {
  const s = emptyState();
  s.devices = [{ name: '70kN Sarsıcı', test: 'Titreşim Testi' }, { name: 'Büyük Kabin', test: 'İklimlendirme Testi' }];
  s.testTypes = ['İklimlendirme Testi', 'Titreşim Testi'];
  const add = (patch) => dispatch(s, { type: 'instrument/save', patch });
  const used = [add({ name: 'Elektrodinamik Sarsıcı', brand: 'X / ES-70LS' }), add({ name: 'İvmeölçer' }), add({ name: 'İklimlendirme Kabini', brand: 'Y', system: 'Büyük Kabin' })];
  assert.equal(systemName({ name: 'Elektrodinamik Sarsıcı', nameEn: '', brand: 'X / 700' }, s.devices), 'Elektrodinamik Sarsıcı X / 700');
  const id = dispatch(s, { type: 'project/create', no: 1, name: 'P26-0001-0002-ACME Testler', folder: 'C:\\P\\2026\\1. A' });
  dispatch(s, { type: 'project/update', id, patch: { instruments: used } });
  const t = (name) => dispatch(s, { type: 'project/add-test', id, test: { name, folder: name } });
  const vib = t('Titreşim Testi');
  t('Düşük Sıcaklık Testi');
  t('Serbest Düşme Testi');
  const days = { all: ['2026-10-09', '2026-10-12'], tests: { [vib]: ['2026-10-09', '2026-10-10'] } };
  const rows = invoiceRows(s.projects[0], s, days);
  assert.deepEqual(rows, [
    { test: 'Titreşim Testi', device: '70kN Sarsıcı', start: '2026-10-09', end: '2026-10-10' },
    { test: 'İklimlendirme Testi', device: 'Büyük Kabin', start: '2026-10-09', end: '2026-10-12' },
    { test: 'Serbest Düşme Testi', device: '', start: '2026-10-09', end: '2026-10-12' },
  ]);
  const r = dispatch(s, { type: 'project/invoice', id, rows });
  assert.deepEqual([r.created, r.added, s.invoices.length], [true, 3, 1]);
  assert.deepEqual([s.invoices[0].code, s.invoices[0].customer], ['P26-0001-0002', 'ACME']);
  assert.deepEqual(dispatch(s, { type: 'project/invoice', id, rows }), { ...r, created: false, added: 0 });
  assert.equal(normalizeState(JSON.parse(JSON.stringify(s))).projects[0].invoiceId, r.invoiceId);
  // One already there with the code, e.g. from the Excel, is used.
  const other = dispatch(s, { type: 'project/create', no: 2, name: 'P26-0009-0009-B', folder: 'C:\\P\\2026\\2. B' });
  const card = dispatch(s, { type: 'invoice/create', code: 'P26-0009-0009', title: 'B' });
  assert.deepEqual(dispatch(s, { type: 'project/invoice', id: other, rows: [] }), { invoiceId: card, created: false, added: 0 });
});

test('a typed customer wins over the title and goes to the invoice', () => {
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', name: 'P26-0001-0003-ACME Testi', folder: 'C:\\P\\2026\\A' });
  const p = () => s.projects.find((x) => x.id === id);
  assert.equal(projectCustomer(p()), 'ACME');
  const { invoiceId } = dispatch(s, { type: 'project/invoice', id });
  const inv = s.invoices.find((x) => x.id === invoiceId);
  assert.equal(inv.customer, 'ACME');
  dispatch(s, { type: 'project/update', id, patch: { customer: ' Beyaz A.Ş. ' } });
  assert.deepEqual([projectCustomer(p()), inv.customer, knownCustomers(s)], ['Beyaz A.Ş.', 'Beyaz A.Ş.', ['Beyaz A.Ş.']]);
  assert.equal(reportInfo(p(), null).customer, 'Beyaz A.Ş.');
  // A name typed on the invoice stays; so does the project's on other changes.
  dispatch(s, { type: 'invoice/update', id: invoiceId, patch: { customer: 'Elle' } });
  dispatch(s, { type: 'project/update', id, patch: { customer: '' } });
  assert.deepEqual([projectCustomer(p()), inv.customer], ['ACME', 'Elle']);
  const own = dispatch(s, { type: 'project/create', name: 'Deneme', customer: 'Mavi', folder: 'C:\\P\\2026\\D' });
  dispatch(s, { type: 'project/update', id: own, patch: { notes: 'not' } });
  const r = dispatch(s, { type: 'project/invoice', id: own });
  assert.equal(s.invoices.find((x) => x.id === r.invoiceId).customer, 'Mavi');
});

test('forms are known by their file names', () => {
  assert.equal(formOf('NUMUNE KABUL (2).pdf').key, 'kabul');
  assert.equal(formOf('çalışma takip formu.pdf').key, 'takip');
  assert.equal(formOf('Kargo.pdf'), null);
  // In this order they are shown and joined into one PDF.
  assert.deepEqual(FORMS.map((f) => f.key), ['takip', 'cihaz', 'kontrol', 'risk', 'kabul']);
});

// A bright sheet, a little turned, on a dark table.
function sheet(w, h, q) {
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  const inside = (x, y) => q.every(([ax, ay], i) => (q[(i + 1) % 4][0] - ax) * (y - ay) - (q[(i + 1) % 4][1] - ay) * (x - ax) >= 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.fill(inside(x, y) ? 150 + (60 * x) / w : 40, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return px;
}

test('a page is found in the photo, pulled straight and whitened', () => {
  const [w, h] = [600, 800];
  const q = [[90, 70], [500, 110], [470, 700], [60, 650]];
  const px = sheet(w, h, q);
  const found = detectPage(px, w, h);
  found.forEach(([x, y], i) => assert.ok(Math.hypot(x * w - q[i][0], y * h - q[i][1]) < 14, `köşe ${i}: ${x * w},${y * h}`));
  const { width, height } = pageSize(found, w, h, 400);
  assert.ok(Math.abs(height / width - Math.SQRT2) < 0.01);
  const flat = straighten(px, w, h, found, width, height);
  const clean = whiten(flat, width, height);
  let white = 0;
  for (let i = 0; i < clean.length; i += 4) if (clean[i] > 240) white++;
  assert.ok(white / (width * height) > 0.95);
  // Nothing stands out: the whole picture.
  assert.deepEqual(detectPage(new Uint8ClampedArray(w * h * 4).fill(200), w, h), FULL_PAGE);
});

test('scans become a PDF whose table points at its objects', () => {
  const jpeg = (w, h) => Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
  assert.deepEqual(jpegSize(jpeg(1000, 1414)), { width: 1000, height: 1414, colours: 3 });
  const text = Buffer.from(makePdf([jpeg(1000, 1414), jpeg(1414, 1000)])).toString('latin1');
  const at = Number(/startxref\n(\d+)/.exec(text)[1]);
  assert.ok(text.startsWith('xref', at));
  const rows = text.slice(at).match(/^\d{10} 00000 n $/gm);
  rows.forEach((r, i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(r.slice(0, 10)))));
  assert.match(text, /Count 2/);
  assert.match(text, /MediaBox \[0 0 841\.89 595\.28\]/);
  assert.throws(() => makePdf([]), /sayfa yok/);
  assert.throws(() => makePdf([Uint8Array.from([1, 2])]), /okunamadı/);
});

test('a project is sent to its folder on the server; what others changed stays', async (t) => {
  const base = tempDir(t);
  const from = path.join(base, '1. P26-0001-002-ACME');
  const server = path.join(base, 'sunucu');
  fs.mkdirSync(path.join(from, 'TEST', 'FOTO'), { recursive: true });
  fs.mkdirSync(path.join(server, 'P26-0001-0021-BAŞKA'), { recursive: true });
  const project = { name: 'P26-0001-002-ACME', folder: path.join(base, '2026', 'x'), createdAt: Date.now() };
  const to = await placeThere(server, project);
  // A new folder there is named with the code alone.
  assert.equal(to, path.join(server, 'P26-0001-002'));
  fs.writeFileSync(path.join(from, 'a.txt'), 'bir');
  fs.writeFileSync(path.join(from, '~$a.docx'), 'kilit');
  fs.writeFileSync(path.join(from, 'TEST', 'FOTO', 'b.jpg'), 'foto');
  const known = {};
  assert.equal((await sendFolder(from, to, known)).copied, 2);
  assert.equal((await sendFolder(from, to, known)).same, 2);
  // Changed here: goes. Changed there: stays, and is told.
  const touch = (f, text, ms) => {
    fs.writeFileSync(f, text);
    fs.utimesSync(f, new Date(ms), new Date(ms));
  };
  touch(path.join(from, 'a.txt'), 'iki!', Date.now() + 60000);
  assert.equal((await sendFolder(from, to, known)).copied, 1);
  assert.equal(fs.readFileSync(path.join(to, 'a.txt'), 'utf8'), 'iki!');
  touch(path.join(to, 'a.txt'), 'başkası', Date.now() + 90000);
  touch(path.join(from, 'a.txt'), 'üç', Date.now() + 120000);
  assert.deepEqual((await sendFolder(from, to, known)).conflicts, ['a.txt']);
  assert.equal(fs.readFileSync(path.join(to, 'a.txt'), 'utf8'), 'başkası');
  assert.equal(fs.existsSync(path.join(to, '~$a.docx')), false);
  // Found again by its code, also in the year's folder.
  fs.mkdirSync(path.join(server, '2026', 'P26-0005-005-ACME eski ad'), { recursive: true });
  assert.equal(await placeThere(server, { ...project, name: 'P26-0005-005-ACME yeni ad' }), path.join(server, '2026', 'P26-0005-005-ACME eski ad'));
  await assert.rejects(placeThere(path.join(base, 'yok'), project), /ulaşılamadı/);
});
