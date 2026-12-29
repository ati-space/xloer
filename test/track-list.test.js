import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrackWorkbook } from '../src/shared/track-list.js';
import { dispatch, emptyState, normalizeState } from '../src/shared/store.js';

const head = ['# ', null, 'İŞİN DURUMU', 'DOSYALARIN TARANMASI', 'SERVERE YÜKLEME', 'M-FİLES ', 'AÇIKLAMA'];
const one = 'P25-0001-0002-ACME Titreşim Testi (TEST250310ACM01)';
const sheets = [
  {
    rows: [
      [' İŞ TAKİP '],
      head,
      [1, one, 'İŞ BİTTİ', 'EVET', 'HAYIR', 'EVET', '2025 - YILI'],
      [2, 'P26-0001-0003-ACME Şok Testi', 'AKTİF DEVAM', 'HAYIR', 'HAYIR', 'HAYIR', 'Rapor  hazırlanacak'],
      [3, 'ABC-EQM', 'PROJE İPTAL', 'HAYIR', 'HAYIR', 'HAYIR', 'PROJE İPTAL'],
      [4, one, 'İŞ BİTTİ', 'HAYIR', 'EVET', 'HAYIR'],
      [5, null, 'BEKLEMEDE'],
      [6, 'P26-0001-0004-ACME', 'BEKLEMEDE'],
    ],
  },
  { rows: [[null, null, 'İŞİN DURUMU'], [null, null, 'BEKLEMEDE']] },
];

test('the follow-up list is read by its headings', () => {
  assert.deepEqual(parseTrackWorkbook(sheets), [
    { name: one, status: 'done', marks: ['scan', 'mfiles', 'server'], notes: '' },
    { name: 'P26-0001-0003-ACME Şok Testi', status: 'active', marks: [], notes: 'Rapor hazırlanacak' },
    { name: 'ABC-EQM', status: 'cancelled', marks: [], notes: '' },
    { name: 'P26-0001-0004-ACME', status: 'waiting', marks: [], notes: '' },
  ]);
  assert.deepEqual(parseTrackWorkbook([{ rows: [['Proje', 'Durum']] }]), []);
});

test('taken over, it completes the projects here and adds the others without a folder', () => {
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', name: 'P26-0001-0003-ACME Şok', folder: 'c:\\p\\2026\\x' });
  dispatch(s, { type: 'project/update', id, patch: { notes: 'Benim notum' } });
  dispatch(s, { type: 'project/sent', id, place: 'server', folder: '\\\\srv\\x' });
  const rows = parseTrackWorkbook(sheets);
  assert.deepEqual(dispatch(s, { type: 'project/track-import', rows }), { added: 3, updated: 1 });
  const [mine, first] = s.projects;
  // Its name and folder stay, and what was uploaded from here is not taken back.
  assert.deepEqual([mine.name, mine.folder, mine.notes, mine.sent.server.folder], ['P26-0001-0003-ACME Şok', 'c:\\p\\2026\\x', 'Benim notum\nRapor hazırlanacak', '\\\\srv\\x']);
  assert.deepEqual([first.folder, first.year, first.status, new Date(first.createdAt).getMonth(), Object.keys(first.sent).sort(), first.sent.scan.hand], ['', 2025, 'done', 2, ['mfiles', 'scan', 'server'], true]);
  // The same list again changes nothing.
  assert.deepEqual(dispatch(s, { type: 'project/track-import', rows }), { added: 0, updated: 4 });
  assert.equal(s.projects[0].notes, 'Benim notum\nRapor hazırlanacak');
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s))).projects, s.projects);

  // Its folder, found on the computer later, goes to it by the code.
  const r = dispatch(s, { type: 'project/import', projects: [{ folder: 'c:\\p\\2025\\y', name: 'P25-0001-0002-ACME Titreşim', year: 2025, at: 1, reports: ['RAPOR\\a.pdf'] }] });
  assert.deepEqual([r.placed, r.added.length, s.projects.length, s.projects[1].folder, s.projects[1].sent.scan.hand], [1, 0, 4, 'c:\\p\\2025\\y', true]);
});

test('a mark is set and taken back by hand', () => {
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', name: 'Bir', folder: 'x' });
  dispatch(s, { type: 'project/mark', id, place: 'scan', on: true });
  assert.equal(s.projects[0].sent.scan.hand, true);
  dispatch(s, { type: 'project/sent', id, place: 'server', folder: 'S' });
  const value = s.projects[0].sent.server;
  dispatch(s, { type: 'project/mark', id, place: 'server', on: false });
  assert.deepEqual(Object.keys(s.projects[0].sent), ['scan']);
  dispatch(s, { type: 'project/mark', id, place: 'server', on: true, value });
  assert.deepEqual(s.projects[0].sent.server, value);
  assert.throws(() => dispatch(s, { type: 'project/mark', id, place: 'forms', on: true }), /işaret/);
});
