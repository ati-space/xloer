import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProjects } from '../src/main/archive.js';
import { createStorage } from '../src/main/storage.js';
import { dispatch, emptyState, normalizeState } from '../src/shared/store.js';
import { cleanProjectName, codeYear, projectYear, yearIn } from '../src/shared/projects.js';
import { OTHER_KIND, byCustomer, byKind, byYear, projectSummary, testKinds } from '../src/shared/project-stats.js';

function tree(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-archive-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of files) {
    const p = path.join(root, f);
    if (f.endsWith('/')) fs.mkdirSync(p, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, 'x');
    }
  }
  return root;
}

test('folder names say the project and its year', () => {
  assert.equal(cleanProjectName('12. P26-0001-0002-ACME Test'), 'P26-0001-0002-ACME Test');
  assert.equal(cleanProjectName('3.P26-0001-0002-ACME'), 'P26-0001-0002-ACME');
  assert.equal(cleanProjectName('70kN Sarsıcı'), '70kN Sarsıcı');
  assert.equal(cleanProjectName('3.5 mm fiş'), '3.5 mm fiş');
  assert.equal(codeYear('P25-0001-0001-ACME'), 2025);
  assert.equal(codeYear('ACME'), null);
  assert.equal(yearIn('2025 PROJELERİ'), 2025);
  assert.equal(yearIn('ACME 120256'), null);
});

test('projects are found under years, customers and loose', async (t) => {
  const root = tree(t, [
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/RAPOR/AR24-0001-0.pdf',
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/RAPOR/eski/taslak.docx',
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/RAPOR/foto.jpg',
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/RAPOR/~$taslak.docx',
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/TEKLİF/teklif.pdf',
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/TEST/DATA/veri.pdf',
    '2024/P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)/TEST/FOTO/foto.pdf',
    // Tested early in 2025, kept under 2025.
    '2025/ÖRNEK A.Ş/3. P24-0002-0002-ÖRNEK Yağmur Testi/',
    '2025/Kodsuz proje/Teklif/a.pdf',
    '2025/Kodsuz proje/Rapor/b.pdf',
    '2025/Evrak/içi/dolu.txt',
    '2026/',
    'RAPOR ŞABLONLARI/AKREDİTE RAPOR/ŞABLON/a.docx',
    'P26-0003-0003-DENEME Şok Testi/AR26-0003-0.pdf',
    'P26-0003-0003-DENEME Şok Testi/teklif.pdf',
    'Ortak/Formlar/x.docx',
  ]);
  const found = await findProjects(root);
  const brief = found.map((p) => [p.year, p.name, p.sure, p.reports.length, p.offers.length]);
  assert.deepEqual(brief, [
    [2026, 'P26-0003-0003-DENEME Şok Testi', true, 1, 1],
    [2025, 'Evrak', false, 0, 0],
    [2025, 'Kodsuz proje', true, 1, 1],
    [2025, 'P24-0002-0002-ÖRNEK Yağmur Testi', true, 0, 0],
    [2024, 'P24-0001-0001-ACME Titreşim Testi (TEST240101ACM01REV0)', true, 2, 1],
  ]);
  assert.ok(found.at(-1).reports.includes(path.join('RAPOR', 'eski', 'taslak.docx')));
  // Data and photos are never taken.
  assert.ok(!found.some((p) => [...p.reports, ...p.offers].some((f) => /veri|foto/.test(f))));
  // One year's folder chosen on its own.
  const one = await findProjects(path.join(root, '2025'));
  assert.deepEqual(one.map((p) => p.year), [2025, 2025, 2025]);
});

test('found projects are taken over once and tied to their invoice', () => {
  const s = emptyState();
  dispatch(s, { type: 'invoice/create', code: 'P20-0001-0001', title: 'ACME Titreşim Testi' });
  const items = [
    { folder: 'C:\\P\\2020\\P20-0001-0001-ACME Titreşim Testi', name: 'P20-0001-0001-ACME Titreşim Testi', year: 2020, at: Date.UTC(2021, 1, 1), reports: ['RAPOR\\a.pdf', '..\\..\\gizli.pdf', 'C:\\x.pdf', 'RAPOR\\a.exe'], offers: ['TEKLİF\\t.pdf', '..\\t.pdf'] },
    { folder: 'C:\\P\\2020\\Raporsuz', name: 'Raporsuz', year: 2020, at: Date.UTC(2020, 1, 1), reports: [] },
    { folder: `C:\\P\\${new Date().getFullYear()}\\Yeni`, name: 'Yeni', year: new Date().getFullYear(), at: Date.now(), reports: [] },
  ];
  const r = dispatch(s, { type: 'project/import', projects: items });
  assert.deepEqual([r.added.length, r.updated, r.linked], [3, 0, 1]);
  const [a, b, c] = normalizeState(JSON.parse(JSON.stringify(s))).projects;
  assert.deepEqual([a.status, a.archived, a.reports, projectYear(a), a.invoiceId], ['done', true, ['RAPOR\\a.pdf'], 2020, s.invoices[0].id]);
  assert.deepEqual(a.offers, ['TEKLİF\\t.pdf']);
  assert.deepEqual([b.status, b.archived, c.status, c.archived], ['done', true, 'active', false]);
  // Again, written otherwise: nothing doubled, reports read anew, notes kept.
  dispatch(s, { type: 'project/update', id: a.id, patch: { notes: 'not' } });
  const again = dispatch(s, { type: 'project/import', projects: [{ ...items[0], folder: 'c:/p/2020/P20-0001-0001-ACME Titreşim Testi', reports: ['RAPOR\\b.pdf'] }] });
  assert.deepEqual([again.added.length, again.updated, s.projects.length], [0, 1, 3]);
  assert.deepEqual([s.projects[0].reports, s.projects[0].notes, s.projects[0].year], [['RAPOR\\b.pdf'], 'not', 2020]);
  // Taken up again, its folder is read like any other's.
  dispatch(s, { type: 'project/update', id: a.id, patch: { status: 'active' } });
  assert.equal(s.projects[0].archived, false);
  dispatch(s, { type: 'project/remove', ids: r.added });
  assert.equal(s.projects.length, 0);
});

test('test kinds are read from titles', () => {
  assert.deepEqual(testKinds(['ACME Titreşim ve Mekanik Şok Testi']), ['Titreşim', 'Mekanik şok']);
  assert.deepEqual(testKinds(['ACME Termal Şok Testi']), ['Termal şok']);
  assert.deepEqual(testKinds(['ACME Şok Testi']), ['Mekanik şok']);
  assert.deepEqual(testKinds(['ACME IPX4 Testi']), ['IP, su ve toz']);
  assert.deepEqual(testKinds(['ACME Anten İvmelenme Testi']), ['İvmelenme']);
  assert.deepEqual(testKinds(['Raporsuz']), [OTHER_KIND]);
});

test('the project dashboard counts years, customers and kinds', () => {
  const item = (year, customer, reports, kinds, status = 'done') => ({ project: { year, status }, customer, reports, kinds });
  const items = [item(2024, 'ACME', 1, ['Titreşim']), item(2026, 'Acme', 0, ['Titreşim', 'Düşme'], 'active'), item(2026, 'ÖRNEK', 2, [OTHER_KIND])];
  assert.deepEqual(projectSummary(items), { projects: 3, customers: 2, reported: 2, active: 1 });
  assert.deepEqual(byYear(items).map((y) => [y.year, y.projects, y.reported]), [[2024, 1, 1], [2025, 0, 0], [2026, 2, 1]]);
  assert.deepEqual(byCustomer(items).map((c) => [c.name, c.projects]), [['ACME', 2], ['ÖRNEK', 1]]);
  assert.deepEqual(byKind(items).map((k) => [k.name, k.projects]), [['Titreşim', 2], ['Düşme', 1], [OTHER_KIND, 1]]);
  assert.deepEqual(byYear([]), []);
});

test('the trial copy starts on a copy of the real data and leaves it alone', (t) => {
  const dir = tree(t, ['asil/']);
  const source = path.join(dir, 'asil', 'xloer-data.json');
  const real = JSON.stringify({ ...emptyState(), settings: { widget: { visible: true } } });
  fs.writeFileSync(source, real);
  const storage = createStorage(path.join(dir, 'deneme'));
  storage.startFrom(source);
  assert.equal(storage.load().settings.widget.visible, false);
  assert.equal(fs.readFileSync(source, 'utf8'), real);
  fs.writeFileSync(storage.file, JSON.stringify(emptyState()));
  const own = fs.readFileSync(storage.file, 'utf8');
  storage.startFrom(source);
  assert.equal(fs.readFileSync(storage.file, 'utf8'), own);
});
