import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readZip, writeZip } from '../src/main/zip.js';
import { deviceForm, fillTestForm, readRiskForm } from '../src/main/test-forms.js';
import { readWorkbook } from '../src/shared/xlsx.js';
import { checklistsFor, formKind, hoursOf, isFilled } from '../src/shared/test-forms.js';
import { permitOn, riskKnown, riskProgress, riskReuse } from '../src/shared/risk-form.js';
import { runFile, isBlocked } from '../src/main/blocked.js';
import { doneFormOf, formOf } from '../src/shared/projects.js';

// sheets: [{ cells: { A1: 'text' }, blank: ['C3'], merges: ['A1:B1'] }]
function workbook(sheets) {
  const row = (ref) => Number(/\d+/.exec(ref)[0]);
  const sheet = ({ cells, blank = [], merges = [] }) => {
    const all = [...Object.keys(cells), ...blank].sort((a, b) => row(a) - row(b) || (a < b ? -1 : 1));
    const rows = [...new Set(all.map(row))].map((n) => `<row r="${n}">${all.filter((r) => row(r) === n).map((r) => (cells[r] ? `<c r="${r}" s="4" t="inlineStr"><is><t>${cells[r]}</t></is></c>` : `<c r="${r}" s="7"/>`)).join('')}</row>`);
    return `<worksheet><sheetData>${rows.join('')}</sheetData><mergeCells>${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells></worksheet>`;
  };
  return writeZip(
    new Map([
      ['xl/workbook.xml', `<workbook><sheets>${sheets.map((_, i) => `<sheet name="S${i}" sheetId="${i + 1}" r:id="r${i}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<Relationships>${sheets.map((_, i) => `<Relationship Id="r${i}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)]),
    ]),
  );
}
const read = (bytes) => readWorkbook(bytes, (d) => zlib.inflateRawSync(d));

test('the follow-up form gets the project, the test and the devices', async () => {
  const form = workbook([
    { cells: { A1: 'TEST ÇALIŞMA TAKİP FORMU', A3: 'Proje Kodu\nProject Code', A5: 'Test Adı', H5: 'Test Süresi (sa)', A7: 'Test Mühendisi\nTest Engineer', A8: 'KONTROL/TEST PARAMETRELERİ' }, blank: ['C3', 'C5', 'I5', 'A9'], merges: ['A3:B3', 'A5:B5', 'A7:B7', 'A8:J8'] },
    { cells: { A5: 'Cihaz Adı', D5: 'Marka/Model/Seri No', H5: 'Gelecek Kalibrasyon Tarihi', A8: 'NOTLAR' }, blank: ['A6'], merges: ['A5:C5', 'D5:G5', 'H5:J5', 'D6:G6', 'D7:G7'] },
  ]);
  const tests = { name: 'Şok <Z>', duration: '30 dakika', standard: '', procedure: 'Seviye [ivme]', values: { ivme: '30 g' } };
  const device = (n) => ({ name: `Cihaz ${n}`, nameEn: '', brand: 'M', serial: String(n), cal: '2027-02-01' });
  const { bytes, left } = await fillTestForm(form, { code: 'P26-1-2', title: 'P26-1-2-ACME İş', customer: 'ACME', engineer: 'A B', test: tests, instruments: [1, 2, 3].map(device) });
  const [one, two] = (await read(bytes)).map((s) => s.rows);
  assert.deepEqual([one[2][2], one[4][2], one[4][8], one[6][2], one[8][0]], ['P26-1-2-ACME İş', 'Şok <Z>', '0,5', 'A B', 'İvme: 30 g']);
  assert.deepEqual([two[5][0], two[5][3], two[6][7], two[7][0], left], ['Cihaz 1', 'M / 1', '01.02.2027', 'NOTLAR', 1]);
  // A cell keeps its look.
  assert.match(readZip(bytes).get('xl/worksheets/sheet1.xml').toString(), /<c r="C3" s="7" t="inlineStr">/);
});

test('a checklist gets its answers beside the label in the same cell; signatures stay empty', async () => {
  const form = workbook([{ cells: { C1: 'Shaker (Sarsıcı) Bakım Kontrol Listesi', A5: 'Proje No:', A9: 'Test Mühendisi:', F9: 'İmza:' } }]);
  assert.equal(formKind(await read(form)), 'sarsici');
  const [{ rows }] = await read((await fillTestForm(form, { code: 'P26-1-2', title: 'P26-1-2-ACME İş', engineer: 'A B', instruments: [] })).bytes);
  assert.deepEqual([rows[4][0], rows[8][0], rows[8][5]], ['Proje No: P26-1-2', 'Test Mühendisi: A B', 'İmza:']);
});

test('the device page may be a form of its own; a filled-in form is no empty one', async () => {
  const devices = { cells: { A1: 'TEST ÇALIŞMA TAKİP FORMU', A3: 'Proje Kodu', A5: 'Cihaz Adı', D5: 'Marka/Model/Seri No', H5: 'Gelecek Kalibrasyon Tarihi' } };
  const follow = { cells: { A1: 'TEST ÇALIŞMA TAKİP FORMU', A3: 'Proje Kodu', A5: 'Test Adı' } };
  assert.equal(formKind(await read(workbook([devices]))), 'cihaz');
  assert.equal(formKind(await read(workbook([follow, devices]))), 'takip');
  assert.equal(isFilled(await read(workbook([follow]))), false);
  assert.equal(isFilled(await read(workbook([{ cells: { ...follow.cells, C3: 'P26-0001-0002-ACME' } }]))), true);
});

test('the device list comes with the notes under it, from the follow-up form when need be', async () => {
  const table = { A1: 'TEST ÇALIŞMA TAKİP FORMU', A3: 'Proje Kodu', A5: 'Cihaz Adı', D5: 'Marka/Model/Seri No', H5: 'Gelecek Kalibrasyon Tarihi' };
  const bare = workbook([{ cells: table }]);
  const full = workbook([{ cells: { ...table, A8: 'NOTLAR' } }]);
  const follow = workbook([{ cells: { A1: 'TEST ÇALIŞMA TAKİP FORMU', A5: 'Test Adı', A30: 'NOTLAR' } }, { cells: { ...table, A8: 'NOTLAR', A9: 'Not 1' } }]);
  assert.equal(await deviceForm(full, follow), full);
  assert.equal(await deviceForm(bare, undefined), bare);
  assert.equal(await deviceForm(undefined, undefined), undefined);
  for (const own of [bare, undefined]) {
    const made = await deviceForm(own, follow);
    const sheets = await read(made);
    assert.deepEqual([sheets.length, sheets[0].name, sheets[0].rows[4][0], sheets[0].rows[8][0]], [1, 'S1', 'Cihaz Adı', 'Not 1']);
    assert.ok(!readZip(made).has('xl/worksheets/sheet1.xml'));
    assert.equal(formKind(sheets), 'cihaz');
  }
});

test('the checklists follow the tests and the machines', () => {
  const t = (...names) => names.map((name) => ({ name }));
  assert.deepEqual(checklistsFor(t('Titreşim Testi', 'Tuz Sisi Testi'), []), ['sarsici', 'korozyon']);
  assert.deepEqual(checklistsFor(t('Termal Şok Testi'), []), ['termal-sok']);
  assert.deepEqual(checklistsFor(t('Yüksek Sıcaklık Testi', 'Solar Radyasyon Testi', 'İvme Testi'), []), ['iklim', 'solar', 'ivme']);
  assert.deepEqual(checklistsFor(t('Titreşim Testi'), [{ name: 'Servohidrolik Sarsıcı' }]), ['servo']);
  assert.deepEqual(['2 saat', '90 dk', '1 gün', '10 çevrim', ''].map(hoursOf), ['2', '1,5', '24', '10 çevrim', '']);
  // Prepared is not yet filled in and signed.
  assert.deepEqual([formOf('KONTROL LİSTESİ - Sarsıcı.xlsx').key, doneFormOf('KONTROL LİSTESİ - Sarsıcı.xlsx'), doneFormOf('KONTROL LİSTESİ.pdf').key], ['kontrol', null, 'kontrol']);
  assert.equal(doneFormOf('CİHAZ LİSTESİ (OTOMATİK).xlsx').key, 'cihaz');
});

test('printed, the follow-up form leaves its device page out and has the control text', async () => {
  const form = workbook([
    { cells: { A1: 'TAKİP FORMU', A5: 'Test Adı', A8: 'KONTROL/TEST PARAMETRELERİ' }, blank: ['A9'] },
    { cells: { A5: 'Cihaz Adı', D5: 'Marka', H5: 'Kalibrasyon Tarihi' }, merges: ['D6:G6'] },
  ]);
  const { bytes } = await fillTestForm(form, { code: 'P', test: { name: 'Şok' }, params: '1. Kontrol\n2. Kayıt', instruments: [{ name: 'Cihaz' }], paper: true });
  const [one, two] = (await read(bytes)).map((s) => s.rows);
  assert.deepEqual([one[4][1], one[8][0], two[5]?.[0]], ['Şok', '1. Kontrol\n2. Kayıt', undefined]);
  assert.deepEqual([...readZip(bytes).get('xl/workbook.xml').toString().matchAll(/<sheet [^>]*>/g)].map(([m]) => /hidden/.test(m)), [false, true]);
});

test('the risk analysis asks in the form’s words, answers nothing itself, prints a permit when needed', async () => {
  const form = workbook([
    { cells: { A1: 'İŞ ÖNCESİ RİSK ANALİZİ', B3: 'Adı Soyadı:', C3: 'Çalışma Test Adı / Proje kodu:', D4: 'Tarih:', B6: 'Görev Adımları', C6: 'Riskler', D6: 'Kontroller', A7: '1', A8: '2', B10: 'Ekip Çalışanlarının imzası', B11: 'Adı Soyadı', C11: 'Adı Soyadı' }, blank: ['B7', 'C7'], merges: ['A1:D2'] },
    { cells: { A1: 'İŞ ÖNCESİ RİSK ANALİZİ', A3: 'SICAK İŞLER Geçerli mi - (Evet) (Hayır)', B3: 'Kontroller', A4: 'Sıcak çalışma izin formu hazırlandı mı?', B4: 'Evet', C4: 'Hayır', A5: 'DİĞER TEHLİKELER', B6: 'Evet', C6: 'Hayır' }, merges: ['A6:A6'] },
    { cells: { E3: 'SICAK ÇALIŞMA İZİN FORMU', B7: 'Çalışma Test Adı:', B10: 'ALINMASI GEREKEN ÖNLEMLER', O10: 'kontrol', Q10: 'Açıklama', O11: 'E', P11: 'H', B12: '1', C12: 'Alan temiz mi?' }, merges: ['D7:R7'] },
  ]);
  assert.equal(formKind(await read(form)), 'risk');
  const parts = await readRiskForm(form);
  const [a, b, permit] = parts;
  const known = riskKnown(parts, { code: 'P26-1-2', tests: 'Şok', engineer: 'A B', sample: '', today: '2026-12-28' });
  const key = (list, label) => list.find((x) => x.label === label).key;
  assert.deepEqual([known[key(a.fields, 'Adı Soyadı')], known[key(a.fields, 'Çalışma Test Adı / Proje kodu')], known[key(a.fields, 'Ekip çalışanı 1')], known[key(permit.fields, 'Çalışma Test Adı')]], ['A B', 'Şok / P26-1-2', undefined, 'Şok']);
  assert.deepEqual([riskProgress(parts, known), permitOn(parts, permit, known)], [{ done: 0, all: 2 }, false]);
  const asked = b.groups[0];
  const step = a.steps[0][0].key;
  const risk = { ...known, [step]: 'Numuneyi bağla', [asked.key]: 'e', [asked.items[0].key]: 'h', [`${b.groups[1].items[0].key}/metin`]: 'Düşme', [permit.questions[0].key]: 'e' };
  assert.deepEqual([permitOn(parts, permit, risk), riskProgress(parts, risk).all, riskReuse(parts, risk)], [true, 3, { [step]: 'Numuneyi bağla' }]);
  const [one, two, three] = (await read((await fillTestForm(form, { risk })).bytes)).map((s) => s.rows);
  assert.deepEqual([one[2][1], one[3][3], one[6][1], one[10][1]], ['Adı Soyadı: A B', 'Tarih: 28.12.2026', 'Numuneyi bağla', 'Adı Soyadı']);
  assert.deepEqual([two[2][0], two[3][1], two[3][2], two[5][0], two[5][1]], ['SICAK İŞLER Geçerli mi - ☒ Evet  ☐ Hayır', '☐ Evet', '☒ Hayır', 'Düşme', 'Evet']);
  assert.deepEqual([three[6][3], three[11][14], three[11][15]], ['Şok', 'X', undefined]);
  assert.match(readZip((await fillTestForm(form, { risk: known })).bytes).get('xl/workbook.xml').toString(), /state="hidden" name="S2"/);
});

test('a program the computer refuses to start is told as such', async () => {
  const err = await new Promise((done) => runFile('x\0', [], {}, done));
  assert.ok(err);
  assert.deepEqual([isBlocked({ code: 'EPERM' }), isBlocked(err)], [true, false]);
});
