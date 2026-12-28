import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pdfText } from '../src/main/pdf-text.js';
import { addTexts, readTexts } from '../src/main/projects.js';
import { readOffer, standardsIn } from '../src/shared/offer.js';
import { fieldsOf, fillValues, shockTotal, standardEn, valueEn } from '../src/shared/test-values.js';

// An offer as they are made: every letter placed on its own, in a font of two
// bytes per letter.
function pdf(lines) {
  const hex = (s) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const content = `BT /F1 9 Tf ${lines.map((l) => `${[...l].map((c) => `<${hex(c)}> Tj 5 0 Td`).join(' ')} 0 -12 Td`).join(' ')} ET`;
  const cmap = '1 beginbfrange <0000> <FFFF> <0000> endbfrange';
  const stream = (n, dict, text) => {
    const data = zlib.deflateSync(Buffer.from(text));
    return Buffer.concat([Buffer.from(`${n} 0 obj << ${dict} /Filter /FlateDecode /Length ${data.length} >> stream\n`), data, Buffer.from('\nendstream endobj\n')]);
  };
  return Buffer.concat([
    Buffer.from('%PDF-1.7\n1 0 obj << /Type /Page /Parent 5 0 R /Contents 2 0 R >> endobj\n5 0 obj << /Type /Pages /Kids [1 0 R] /Resources << /Font << /F1 3 0 R >> >> >> endobj\n3 0 obj << /Type /Font /Subtype /Type0 /ToUnicode 4 0 R >> endobj\n'),
    stream(2, '', content),
    stream(4, '', cmap),
  ]);
}
const LINES = ['No', 'Tutar', '1', 'Sarsıcı ile mekanik şok test hizmeti08S', 'ABC70X08S', 'MIL-STD-810H Method 516.8 Procedure I (30 g 11 ms)', 'MIL-STD-810H Method 516.8 Procedure IV', 'Maksimum Kuvvet: 140 kN', 'Akreditasyon Kapsamında', '€ 10.00', '2', 'Sarsıcı ile titreşim test hizmeti', 'ABD70Y02', 'Titreşim Testi - 1 (Kara Yolu)', 'Titreşim Testi - 2 (Hava Yolu)', 'Akreditasyon Kapsamı Dışında', '€ 20.00', '3', 'İklim kabini testleri', 'ABE20Z03', 'Nem testi, EN 60068-2-30', 'Akreditasyon Kapsamında', '€ 5.00', '4', 'Akredite Test Raporu', 'ABF10W04', '€ 1.00'];

test('an offer’s PDF is read, and its services become tests', () => {
  const text = pdfText(pdf(LINES));
  assert.deepEqual(text.split('\n'), LINES);
  const [shock, vibration, climate, report] = readOffer(text);
  assert.deepEqual([shock.code, shock.standard, shock.accredited, shock.tests.map((t) => t.name)], ['ABC70X08S', 'MIL-STD-810H Method 516.8 Procedure I, IV', true, ['Mekanik Şok Testi']]);
  assert.equal(shock.title, 'Sarsıcı ile mekanik şok test hizmeti');
  assert.equal(shock.note, 'MIL-STD-810H Method 516.8 Procedure I (30 g 11 ms) MIL-STD-810H Method 516.8 Procedure IV');
  assert.deepEqual(vibration.tests.map((t) => t.name), ['Titreşim Testi (Kara Yolu)', 'Titreşim Testi (Hava Yolu)']);
  assert.equal(vibration.accredited, false);
  assert.deepEqual([climate.tests[0].kind, climate.choices.length, climate.standard], ['Nem Testi', 4, 'EN 60068-2-30']);
  assert.deepEqual(report.tests, []);
});

test('what is no readable PDF gives nothing', () => {
  for (const bad of [Buffer.from(''), Buffer.from('merhaba'), Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page /Contents 9 0 R >> endobj 2 0 obj << /Length 5 >> stream\nxx')]) assert.deepEqual(readOffer(pdfText(bad)), []);
  assert.deepEqual(standardsIn('MIL-STD-810H, sonra MIL-STD-810H Method 514.8 ve UN 38.3'), ['MIL-STD-810H Method 514.8', 'UN 38.3']);
});

test('the gaps of a procedure are its values, one for both languages', () => {
  const t = {
    procedure: '[Darbe şekli], [ivme], [darbe süresi] [eksen sayısı] eksende, her yönde [darbe sayısı] darbe; [özel ayar], {süre}',
    procedureEn: '[pulse shape], [acceleration], [pulse duration] in [number of axes] axes, [number of shocks] shocks; [special setting]',
    values: { 'darbe sekli': 'Yarım sinüs', ivme: '30', 'darbe suresi': '11 ms', 'eksen sayisi': '3', 'darbe sayisi': '3', 'ozel ayar': '1 saat' },
  };
  assert.deepEqual(fieldsOf(t).map((f) => f.key), ['darbe sekli', 'ivme', 'darbe suresi', 'eksen sayisi', 'darbe sayisi', 'ozel ayar']);
  assert.equal(fillValues(t.procedure, t), 'Yarım sinüs, 30 g, 11 ms 3 eksende, her yönde 3 darbe; 1 saat, {süre}');
  assert.equal(fillValues(t.procedureEn, t, 'en'), 'half-sine, 30 g, 11 ms in 3 axes, 3 shocks; 1 hour');
  assert.equal(shockTotal(t), 18);
  assert.equal(standardEn('MIL-STD-810H Yöntem 503.7 Prosedür I-C'), 'MIL-STD-810H Method 503.7 Procedure I-C');
  assert.equal(fieldsOf({ procedure: '[pH aralığı]' })[0].label, 'pH aralığı');
  // Not typed: the gap stays, for the report to mark.
  assert.equal(fillValues('[ivme] ve [yüksek sıcaklık]°C', { procedure: '', values: { 'yuksek sicaklik': '+71' } }), '[ivme] ve +71°C');
  assert.deepEqual(['2 saat', '1,5 saat', '1 dakika', '11 saat'].map(valueEn), ['2 hours', '1.5 hours', '1 minute', '11 hours']);
});

test('test texts are added; those in use stay as they are', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-texts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'yeni.json');
  const dir = path.join(root, 'RAPOR ŞABLONLARI');
  const write = (tests) => fs.writeFileSync(file, JSON.stringify({ disclaimer: { tr: 'x' }, tests }));
  write([{ name: 'A Testi', procedure: 'bir' }]);
  assert.deepEqual(await addTexts(dir, file), { added: ['A Testi'], kept: 0 });
  write([{ name: 'a testi', procedure: 'başka' }, { name: 'B Testi' }]);
  assert.deepEqual(await addTexts(dir, file), { added: ['B Testi'], kept: 1 });
  assert.deepEqual((await readTexts(dir)).tests.map((x) => x.procedure), ['bir', '']);
  write([]);
  await assert.rejects(addTexts(dir, file), /bulunamadı/);
});
