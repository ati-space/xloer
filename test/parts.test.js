import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dispatch, emptyState, normalizeState } from '../src/shared/store.js';
import { forReport } from '../src/shared/project-facts.js';
import { partsOf, sectionsOf } from '../src/shared/projects.js';
import { createPartFolder, createProjectFolder, listForms, movePartFolder, partMisplaced, scanProject } from '../src/main/projects.js';
import { findReports } from '../src/main/archive.js';

function divided() {
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', name: 'P26-0001-0002-ACME Testler (TEST260101ACM01REV0)', folder: 'C:\\P\\A' });
  const a = dispatch(s, { type: 'project/add-part', id, name: 'Titreşim', folder: 'C:\\P\\A\\TİTREŞİM' });
  const b = dispatch(s, { type: 'project/add-part', id, name: 'Sıcaklık', folder: 'C:\\P\\A\\SICAKLIK' });
  return { s, id, a, b, get: (x) => s.projects.find((p) => p.id === x) };
}

test('a sub-project belongs to its project, moves and goes with it', () => {
  const { s, id, a, get } = divided();
  assert.deepEqual(partsOf(s.projects, id).map((p) => p.name), ['Titreşim', 'Sıcaklık']);
  assert.deepEqual(sectionsOf(get(a)).map((x) => x.key), ['data', 'foto', 'once', 'form', 'rapor']);
  assert.throws(() => dispatch(s, { type: 'project/add-part', id: a, name: 'x', folder: 'C:\\x' }), /olmaz/);
  dispatch(s, { type: 'project/update', id: a, patch: { name: 'Titreşim ve şok' } });
  dispatch(s, { type: 'project/update', id, patch: { name: 'başka', folder: 'D:\\Q' } });
  assert.deepEqual([get(a).name, get(a).folder, get(id).name.slice(0, 3)], ['Titreşim ve şok', 'D:\\Q\\TİTREŞİM', 'P26']);
  // Kept over a restart; without its project it stands on its own.
  assert.equal(normalizeState(JSON.parse(JSON.stringify(s))).projects[1].parent, id);
  assert.equal(normalizeState({ ...s, projects: s.projects.slice(1) }).projects[0].parent, null);
  dispatch(s, { type: 'project/remove', id });
  assert.deepEqual(s.projects, []);
});

test('its report says the project’s name and details, with its own number', () => {
  const { s, id, a, b, get } = divided();
  dispatch(s, { type: 'project/add-test', id: a, test: { name: 'Titreşim', folder: 'T' } });
  dispatch(s, { type: 'project/add-test', id: b, test: { name: 'Sıcaklık', folder: 'S' } });
  dispatch(s, { type: 'project/update', id, patch: { info: { sample: 'Kutu', reportNo: 'AR-1', tested: 'dün' } } });
  dispatch(s, { type: 'project/update', id: a, patch: { info: { reportNo: 'AR-2' } } });
  const own = forReport(get(a), s.projects);
  assert.deepEqual([own.name, own.info.sample, own.info.reportNo, own.info.tested], [get(id).name, 'Kutu', 'AR-2', '']);
  assert.deepEqual(forReport(get(id), s.projects, [get(a), get(b)]).tests.map((t) => t.name), ['Titreşim', 'Sıcaklık']);
  assert.deepEqual(forReport(get(id), s.projects).tests, []);
});

test('the same test done in two sub-projects is invoiced twice, and only once each', () => {
  const { s, id } = divided();
  const rows = [{ test: 'Titreşim', device: 'A', start: '2026-01-01', end: '2026-01-01' }, { test: 'Titreşim', device: 'A', start: '2026-02-01', end: '2026-02-01' }];
  assert.equal(dispatch(s, { type: 'project/invoice', id, rows }).added, 2);
  assert.equal(dispatch(s, { type: 'project/invoice', id, rows }).added, 0);
});

test('its folders are made inside the project’s, and its reports are found there', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-parts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { folder } = await createProjectFolder(root, 'A');
  const dir = await createPartFolder(folder, 'Titreşim', []);
  // The project's own folders stay as they are; the sub-project is in RAPOR.
  assert.equal(path.relative(folder, dir), path.join('RAPOR', 'TİTREŞİM'));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['FİKSTÜR', 'RAPOR', 'TEKLİF', 'TEST']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['RAPOR', 'TEST']);
  assert.equal(path.basename(await createPartFolder(folder, 'titreşim', [{ folder: dir }])), 'TİTREŞİM (2)');
  await assert.rejects(createPartFolder(folder, ' ', []), /boş olamaz/);
  fs.writeFileSync(path.join(dir, 'RAPOR', 'AR.pdf'), 'x');
  fs.writeFileSync(path.join(dir, 'TEST', 'DATA', 'veri.pdf'), 'x');
  assert.deepEqual(await findReports(folder), [path.join('RAPOR', 'TİTREŞİM', 'RAPOR', 'AR.pdf')]);
  assert.deepEqual((await scanProject(folder, [], [dir])).sections.rapor.map((f) => f.name), ['TİTREŞİM (2)']);
});

test('a sub-project made beside the project’s folders is moved into RAPOR, never over another', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-parts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { folder } = await createProjectFolder(root, 'A');
  const old = path.join(folder, 'LEG A');
  fs.mkdirSync(path.join(old, 'TEST TAKİP FORMLARI'), { recursive: true });
  fs.writeFileSync(path.join(old, 'TEST TAKİP FORMLARI', 'NUMUNE KABUL.pdf'), 'x');
  assert.equal(partMisplaced(folder, old), true);
  const now = await movePartFolder(folder, old);
  assert.equal(now, path.join(folder, 'RAPOR', 'LEG A'));
  assert.equal(fs.existsSync(old), false);
  // Its forms' folder of before stays in use.
  assert.deepEqual((await listForms(now)).map((f) => f.name), ['NUMUNE KABUL.pdf']);
  assert.equal(await movePartFolder(folder, now), now);
  fs.mkdirSync(old);
  await assert.rejects(movePartFolder(folder, old), /zaten var/);
});
