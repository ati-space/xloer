import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearSent, placeThere, planSend, sendFolder } from '../src/main/transfer.js';

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-send-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const make = (file, text = 'x') => {
    const f = path.join(base, file);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    return f;
  };
  return { base, make, dir: (d) => fs.mkdirSync(path.join(base, d), { recursive: true }), at: (d) => path.join(base, d) };
}
const project = { name: 'P26-0001-0002-ACME Test (TEST260101ACM01)', folder: 'C:\\P\\2026\\x', createdAt: Date.now() };

test('the year’s folder and the project’s, named with its code, are found on the server', async (t) => {
  const { dir, at } = setup(t);
  dir('S/TAKİP_2025/P25-0001-0001');
  dir('S/TAKİP_2026/P26-0001-00021');
  dir('S/EXCEL 2026');
  const year = at('S/TAKİP_2026');
  assert.equal(await placeThere(at('S'), project), path.join(year, 'P26-0001-0002'));
  // Chosen: the year's folder itself, or last year's.
  assert.equal(await placeThere(year, project), path.join(year, 'P26-0001-0002'));
  assert.equal(await placeThere(at('S/TAKİP_2025'), project), path.join(year, 'P26-0001-0002'));
  dir('S/TAKİP_2026/P26-0001-0002 Oda - 1');
  assert.equal(await placeThere(at('S'), project), path.join(year, 'P26-0001-0002 Oda - 1'));
  dir('S/TAKİP_2026/P26-0001-0002 Oda - 2');
  await assert.rejects(placeThere(at('S'), project), /birden fazla/);
  dir('S/TAKİP_2026/P26-0001-0002');
  assert.equal(await placeThere(at('S'), project), path.join(year, 'P26-0001-0002'));
  await assert.rejects(placeThere(at('S'), { ...project, name: 'P27-1-1-A', folder: 'C:\\P\\2027\\x' }), /2027 yılının klasörü/);
});

test('a new folder there gets the usual empty ones; the plan asks about offers and other versions', async (t) => {
  const { make, dir, at } = setup(t);
  dir('S/2026/___BOŞ_KLASÖRLER/TALEP');
  dir('S/2026/___BOŞ_KLASÖRLER/TEST/Foto');
  make('P/TEKLİF/bizim.pdf', 'teklif');
  make('P/TEST/FOTO/a.jpg', 'foto');
  make('P/RAPOR/r.docx', 'rapor');
  const to = await placeThere(at('S'), project);
  assert.deepEqual([(await planSend(at('P'), to)).exists, (await planSend(at('P'), to)).copy], [false, 3]);
  assert.equal(fs.existsSync(to), false);
  const known = {};
  await sendFolder(at('P'), to, known);
  assert.deepEqual(fs.readdirSync(to).sort(), ['RAPOR', 'TALEP', 'TEKLİF', 'TEST']);
  // "Foto" there is the same folder as "FOTO" here.
  assert.deepEqual(fs.readdirSync(path.join(to, 'TEST')), ['Foto']);
  assert.equal((await planSend(at('P'), to, known)).same, 3);

  make('S/2026/P26-0001-0002/TEKLİF/onların.pdf', 'başka');
  const later = new Date(Date.now() + 60000);
  fs.utimesSync(make('S/2026/P26-0001-0002/RAPOR/r.docx', 'orada değişti'), later, later);
  make('P/TEKLİF/yeni.pdf', 'yeni teklif');
  const plan = await planSend(at('P'), to, known);
  assert.deepEqual([plan.conflicts, plan.newOffers, plan.offers], [[path.join('RAPOR', 'r.docx')], [path.join('TEKLİF', 'yeni.pdf')], ['onların.pdf']]);
  const r = await sendFolder(at('P'), to, known, { [path.join('RAPOR', 'r.docx')]: 'both', [path.join('TEKLİF', 'yeni.pdf')]: 'skip' });
  assert.deepEqual([r.copied, r.conflicts], [1, []]);
  assert.equal(fs.readFileSync(path.join(to, 'RAPOR', 'r.docx'), 'utf8'), 'orada değişti');
  assert.equal(fs.readFileSync(path.join(to, 'RAPOR', 'r (2).docx'), 'utf8'), 'rapor');
  assert.equal(fs.existsSync(path.join(to, 'TEKLİF', 'yeni.pdf')), false);
  // Decided once, not asked again until it changes here.
  assert.deepEqual((await planSend(at('P'), to, known)).conflicts, []);
});

test('only data and photos that are the same on the server leave this computer', async (t) => {
  const { make, at } = setup(t);
  make('P/TEST/DATA/a.csv', '1');
  make('P/TEST/DATA/b.csv', '2');
  make('P/RAPOR/r.pdf', '3');
  await sendFolder(at('P'), at('S'), {});
  make('S/TEST/DATA/b.csv', '9');
  const gone = [];
  const r = await clearSent(at('P'), at('S'), [path.join('TEST', 'DATA')], async (f) => gone.push(path.basename(f)));
  assert.deepEqual([gone, r.count, r.kept], [['a.csv'], 1, [path.join('TEST', 'DATA', 'b.csv')]]);
});
