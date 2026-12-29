import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dispatch, emptyState, normalizeState } from '../src/shared/store.js';
import { folderSafe, placeForYear, projectYear, siblingYear } from '../src/shared/projects.js';
import { addFiles, addTemplates, createProjectFolder, createTestFolders, newestTemplate, readTexts, renameProjectFolder, scanProject, scanTemplates, sectionFile, templateFile } from '../src/main/projects.js';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-projects-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('folder names are safe for Windows and keep Turkish letters', () => {
  assert.equal(folderSafe('ACME İnvertör Testi'), 'ACME İnvertör Testi');
  assert.equal(folderSafe('a/b\\c:d*?"<>|'), 'a-b-c-d------');
  assert.equal(folderSafe('  proje   adı. . '), 'proje adı');
  assert.equal(folderSafe('...'), '');
});

test('projects go to their year’s folder', () => {
  const at = (year) => ({ folder: `C:\\P\\${year}\\X` });
  assert.equal(placeForYear('C:\\P\\2026', 2027), 'C:\\P\\2027');
  assert.equal(placeForYear('C:\\P\\2027', 2026), 'C:\\P\\2027');
  assert.equal(placeForYear('C:\\P\\İşler', 2027), 'C:\\P\\İşler');
  assert.equal(placeForYear('', 2027), '');
  assert.equal(siblingYear('C:\\P\\2027', 2026), 'C:\\P\\2026');
  assert.equal(siblingYear('C:\\P\\İşler', 2026), 'C:\\P\\İşler');
  // The folder's year counts, not the day the project was made.
  const made = new Date(2026, 11, 27).getTime();
  assert.equal(projectYear({ ...at(2027), createdAt: made }), 2027);
  assert.equal(projectYear({ folder: 'C:\\P\\İşler\\1. X', createdAt: made }), 2026);
});

test('a new project makes its folder with the subfolders', async (t) => {
  const root = tempDir(t);
  const first = await createProjectFolder(root, 'Birinci');
  assert.equal(path.basename(first.folder), 'Birinci');
  for (const sub of ['TEST/DATA', 'TEST/FOTO', 'TEST/TEST TAKİP FORMLARI']) assert.ok(fs.statSync(path.join(first.folder, sub)).isDirectory(), sub);
  assert.deepEqual(fs.readdirSync(first.folder).sort(), ['FİKSTÜR', 'RAPOR', 'TEKLİF', 'TEST']);
  // One already there is never taken over.
  await assert.rejects(createProjectFolder(root, 'Birinci'), /zaten var/);
});

test('a bad name or place makes nothing', async (t) => {
  const root = tempDir(t);
  await assert.rejects(createProjectFolder(root, ' .. '), /boş olamaz/);
  await assert.rejects(createProjectFolder(path.join(root, 'yok'), 'Ad'), /bulunamadı/);
  await assert.rejects(createProjectFolder('goreli', 'Ad'), /bulunamadı/);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('added files are copied, never overwriting one there', async (t) => {
  const root = tempDir(t);
  const { folder } = await createProjectFolder(root, 'Proje');
  const src = path.join(root, 'teklif.pdf');
  fs.writeFileSync(src, 'bir');
  assert.deepEqual((await addFiles(folder, 'teklif', [src])).added, ['teklif.pdf']);
  fs.writeFileSync(src, 'iki');
  const again = await addFiles(folder, 'teklif', [src, path.join(root, 'yok.pdf'), root]);
  assert.deepEqual(again.added, ['teklif (2).pdf']);
  assert.equal(again.failed.length, 2);
  assert.equal(fs.readFileSync(path.join(folder, 'TEKLİF', 'teklif.pdf'), 'utf8'), 'bir');
  assert.ok(fs.existsSync(src));
  const scan = await scanProject(folder);
  assert.deepEqual(scan.sections.teklif.map((f) => f.name), ['teklif (2).pdf', 'teklif.pdf']);
  assert.equal(scan.sections.data.length, 0);
  assert.equal((await scanProject(path.join(root, 'yok'))).exists, false);
});

test('a listed file cannot point outside its folder', () => {
  for (const bad of ['..', '../x', '..\\x', 'a/b', '', null]) assert.throws(() => sectionFile('/p', 'data', bad), /Geçersiz/);
  assert.throws(() => sectionFile('/p', '../..', 'x'), /Bilinmeyen/);
});

test('older data gains projects without losing anything; projects survive a reload', () => {
  const old = emptyState();
  delete old.projects;
  delete old.settings.projectsDir;
  dispatch(old, { type: 'invoice/create', code: 'P26-0001-0001', title: 'ACME' });
  dispatch(old, { type: 'task/create', listId: 'inbox', title: 'Görev' });
  const s = normalizeState(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(s.projects, []);
  assert.equal(s.settings.projectsDir, '');
  assert.deepEqual(s.tasks, old.tasks);
  assert.deepEqual(s.invoices, old.invoices);

  dispatch(s, { type: 'settings/update', patch: { projectsDir: 'D:\\Projeler' } });
  const id = dispatch(s, { type: 'project/create', no: 1, name: 'Bir', folder: 'D:\\Projeler\\1. Bir' });
  dispatch(s, { type: 'project/update', id, patch: { report: 'accredited', status: 'waiting', notes: 'Bir\niki  ' } });
  const back = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.projects, s.projects);
  assert.equal(back.projects[0].report, 'accredited');
  assert.equal(back.projects[0].status, 'waiting');
  assert.equal(back.projects[0].notes, 'Bir\niki');
  assert.equal(back.settings.projectsDir, 'D:\\Projeler');
  dispatch(s, { type: 'project/update', id, patch: { report: 'uydurma' } });
  assert.equal(s.projects[0].report, null);
  dispatch(s, { type: 'project/remove', id });
  assert.deepEqual(s.projects, []);
});

test('report templates are kept per kind, in a place that exists', async (t) => {
  const base = tempDir(t);
  const root = path.join(base, 'RAPOR ŞABLONLARI');
  const file = path.join(base, 'sablon.docx');
  fs.writeFileSync(file, 'x');
  assert.deepEqual((await scanTemplates('')).akredite, { sablon: [], ornek: [] });
  assert.deepEqual((await addTemplates(root, 'akredite', 'sablon', [file])).added, ['sablon.docx']);
  const kinds = await scanTemplates(root);
  assert.equal(kinds.akredite.sablon[0].name, 'sablon.docx');
  assert.deepEqual(kinds.accredited, { sablon: [], ornek: [] });
  assert.ok(fs.existsSync(path.join(root, 'AKREDİTE RAPOR', 'ŞABLON', 'sablon.docx')));
  await assert.rejects(addTemplates(path.join(base, 'yok', 'x'), 'akredite', 'ornek', [file]), /bulunamadı/);
  await assert.rejects(addTemplates('', 'akredite', 'ornek', [file]), /bulunamadı/);
  await assert.rejects(addTemplates(root, 'uydurma', 'ornek', [file]), /Bilinmeyen/);
  assert.throws(() => templateFile(root, 'akredite', 'sablon', '..'), /Geçersiz/);
});

test('projects of the first draft, only done or not, keep their state', () => {
  const s = normalizeState({ ...emptyState(), projects: [{ id: 'a', no: 1, name: 'A', folder: 'x', done: true }, { id: 'b', no: 2, name: 'B', folder: 'y', done: false }] });
  assert.deepEqual(s.projects.map((p) => p.status), ['done', 'active']);
  assert.deepEqual(s.projects[0].tests, []);
  dispatch(s, { type: 'project/update', id: 'a', patch: { status: 'uydurma' } });
  assert.equal(s.projects[0].status, 'active');
});

test('a test gets its own folders for data and photos, and its files stay apart', async (t) => {
  const root = tempDir(t);
  const { folder } = await createProjectFolder(root, 'Proje');
  const name = await createTestFolders(folder, 'Titreşim Testi', []);
  assert.equal(name, 'TİTREŞİM TESTİ');
  const test1 = { id: 't1', folder: name };
  assert.equal(await createTestFolders(folder, 'titreşim testi', [test1]), 'TİTREŞİM TESTİ (2)');
  await assert.rejects(createTestFolders(folder, ' .. ', []), /boş olamaz/);
  const src = path.join(root, 'a.jpg');
  fs.writeFileSync(src, 'x');
  await addFiles(folder, 'foto', [src], test1, 'once');
  await addFiles(folder, 'data', [src], test1, 'veri');
  await addFiles(folder, 'foto', [src]);
  assert.ok(fs.existsSync(path.join(folder, 'TEST', 'FOTO', 'TİTREŞİM TESTİ', 'TEST ÖNCESİ', 'a.jpg')));
  const scan = await scanProject(folder, [test1]);
  assert.deepEqual(Object.entries(scan.tests.t1).map(([k, v]) => [k, v.length]), [['veri', 1], ['profil', 0], ['once', 1], ['duzenek', 0], ['sonra', 0]]);
  assert.deepEqual(scan.sections.foto.map((f) => f.name), ['TİTREŞİM TESTİ (2)', 'a.jpg']);
  // A group of the other section, or a folder name that leads elsewhere.
  await assert.rejects(addFiles(folder, 'data', [src], test1, 'once'), /Bilinmeyen/);
  await assert.rejects(addFiles(folder, 'data', [src], { id: 'x', folder: '..' }, 'veri'), /Bilinmeyen/);
});

test('a dropped folder: whole into the data, its photos one by one', async (t) => {
  const root = tempDir(t);
  const { folder } = await createProjectFolder(root, 'A');
  const one = { id: 't1', folder: await createTestFolders(folder, 'Şok', []) };
  const from = path.join(root, 'Kayıt 1.5g');
  fs.mkdirSync(path.join(from, 'alt'), { recursive: true });
  for (const f of ['a.jpg', 'Thumbs.db', 'alt/b.jpg']) fs.writeFileSync(path.join(from, f), f);
  assert.deepEqual((await addFiles(folder, 'data', [from], one, 'veri')).added, ['Kayıt 1.5g']);
  assert.deepEqual((await addFiles(folder, 'data', [from], one, 'veri')).added, ['Kayıt 1.5g (2)']);
  assert.deepEqual((await addFiles(folder, 'foto', [from], one, 'once')).added, ['a.jpg', 'b.jpg']);
  const scan = await scanProject(folder, [one]);
  // The profile's folder is a group of its own, not a file of this one.
  assert.deepEqual(scan.tests.t1.veri.map((f) => [f.name, f.dir]), [['Kayıt 1.5g', true], ['Kayıt 1.5g (2)', true]]);
  assert.equal(fs.readFileSync(path.join(folder, 'TEST/DATA/ŞOK/Kayıt 1.5g/alt/b.jpg'), 'utf8'), 'alt/b.jpg');
  assert.equal((await addFiles(folder, 'data', [folder], one, 'veri')).failed.length, 1);
  assert.match((await addFiles(folder, 'data', [path.join(root, 'yok')], one, 'veri')).failed[0].error, /bulunamadı/);
});

test('a renamed project takes its folder and sub-projects along', async (t) => {
  const root = tempDir(t);
  const { folder } = await createProjectFolder(root, 'P26-0001-0001-ACME Şok');
  await createProjectFolder(root, 'Dolu');
  fs.writeFileSync(path.join(folder, 'RAPOR', 'r.docx'), 'x');
  await assert.rejects(renameProjectFolder(folder, 'dolu'), /zaten var/);
  await assert.rejects(renameProjectFolder(folder, ' . '), /boş/);
  const name = 'P26-0001-0001-ACME Titreşim: X/Y';
  const next = await renameProjectFolder(folder, name);
  assert.equal(path.basename(next), 'P26-0001-0001-ACME Titreşim- X-Y');
  assert.ok(fs.existsSync(path.join(next, 'RAPOR', 'r.docx')) && !fs.existsSync(folder));
  const upper = await renameProjectFolder(next, 'P26-0001-0001-ACME TİTREŞİM- X-Y');
  assert.ok(fs.readdirSync(root).includes(path.basename(upper)));
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', name: 'eski', folder: 'C:\\P\\eski' });
  const part = dispatch(s, { type: 'project/add-part', id, name: 'Leg A', folder: 'C:\\P\\eski\\RAPOR\\LEG A' });
  dispatch(s, { type: 'project/rename', id, name: ' yeni ', folder: 'C:\\P\\yeni' });
  assert.deepEqual(s.projects.map((p) => [p.name, p.folder]), [['yeni', 'C:\\P\\yeni'], ['Leg A', 'C:\\P\\yeni\\RAPOR\\LEG A']]);
  assert.throws(() => dispatch(s, { type: 'project/rename', id: part, name: 'x', folder: 'y' }));
});

test('tests of a project: order, captions and texts survive a reload', () => {
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', no: 1, name: 'Bir', folder: 'D:\\1. Bir' });
  const a = dispatch(s, { type: 'project/add-test', id, test: { name: 'Titreşim Testi', folder: 'A' } });
  const b = dispatch(s, { type: 'project/add-test', id, test: { name: 'Şok', folder: 'B' } });
  dispatch(s, { type: 'project/update-test', id, testId: a, patch: { folder: 'BAŞKA', result: 'ok ', order: { once: ['2.jpg', '1.jpg'], uydurma: ['x'] }, captions: { once: { '2.jpg': ' X-Ekseni ', '1.jpg': '' } } } });
  dispatch(s, { type: 'project/move-test', id, testId: b, by: -1 });
  dispatch(s, { type: 'project/move-test', id, testId: b, by: -1 });
  const back = normalizeState(JSON.parse(JSON.stringify(s))).projects[0];
  assert.deepEqual(back.tests.map((x) => x.name), ['Şok', 'Titreşim Testi']);
  assert.equal(back.tests[1].folder, 'A');
  assert.equal(back.tests[1].result, 'ok');
  assert.deepEqual(back.tests[1].order, { once: ['2.jpg', '1.jpg'] });
  assert.deepEqual(back.tests[1].captions, { once: { '2.jpg': 'X-Ekseni' } });
  dispatch(s, { type: 'project/remove-test', id, testId: a });
  assert.equal(s.projects[0].tests.length, 1);
});

test('the newest .docx is the template, and the texts file is read or refused clearly', async (t) => {
  const root = path.join(tempDir(t), 'Ş');
  const src = path.join(path.dirname(root), 'eski.doc');
  fs.writeFileSync(src, 'x');
  await addTemplates(root, 'akredite', 'sablon', [src]);
  assert.equal(await newestTemplate(root, 'akredite'), null);
  const docx = path.join(path.dirname(root), 'yeni.docx');
  fs.writeFileSync(docx, 'x');
  await addTemplates(root, 'akredite', 'sablon', [docx]);
  assert.equal(path.basename(await newestTemplate(root, 'akredite')), 'yeni.docx');
  assert.deepEqual(await readTexts(root), { disclaimer: {}, tests: [] });
  fs.writeFileSync(path.join(root, 'TEST METİNLERİ.json'), JSON.stringify({ tests: [{ name: 'Şok', pass: 'Hasar yok', baska: 1 }, { nameEn: 'adsız' }] }));
  const { tests } = await readTexts(root);
  assert.equal(tests.length, 1);
  assert.equal(tests[0].pass, 'Hasar yok');
  assert.equal('baska' in tests[0], false);
  fs.writeFileSync(path.join(root, 'TEST METİNLERİ.json'), '{ bozuk');
  await assert.rejects(readTexts(root), /yazımı bozuk/);
});

test('the first project of a new year makes the year folder', async (t) => {
  const base = tempDir(t);
  fs.mkdirSync(path.join(base, '2026'));
  const made = await createProjectFolder(path.join(base, '2027'), 'Yeni');
  assert.equal(made.folder, path.join(base, '2027', 'Yeni'));
  await assert.rejects(createProjectFolder(path.join(base, 'Yanlış'), 'Yeni'), /bulunamadı/);
});
