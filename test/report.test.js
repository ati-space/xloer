import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allCategories, bothNames, byCategory, calState, categoryOf, instrumentName, parseDay, parseInstrumentWorkbook } from '../src/shared/instruments.js';
import { dispatch, emptyState, normalizeState } from '../src/shared/store.js';
import { parseXml, writeXml } from '../src/shared/xml.js';
import { readZip, writeZip } from '../src/main/zip.js';
import { axisOf, buildReport, captionOf, chartGaps, chartOrder, ordered, pickPhotos } from '../src/main/report.js';

test('days are read as Excel and people write them', () => {
  assert.equal(parseDay(46423), '2027-02-05');
  assert.equal(parseDay('05.01.2027'), '2027-01-05');
  assert.equal(parseDay('2027-01-05'), '2027-01-05');
  for (const none of ['N/A', '', null, '31.02.2027', 12]) assert.equal(parseDay(none), null);
  const i = (cal) => ({ cal });
  assert.equal(calState(i(null), '2026-12-27'), 'none');
  assert.equal(calState(i('2026-12-26'), '2026-12-27'), 'over');
  assert.equal(calState(i('2026-12-27'), '2026-12-27'), 'soon');
  assert.equal(calState(i('2027-06-01'), '2026-12-27'), 'ok');
});

test('device names are known in both languages', () => {
  assert.deepEqual(bothNames('Accelerometer '), { name: 'İvmeölçer', nameEn: 'Accelerometer' });
  assert.deepEqual(bothNames('ŞERİTMETRE'), { name: 'Şeritmetre', nameEn: 'Tape Measure' });
  assert.deepEqual(bothNames('Mezür-2'), { name: 'Mezür-2', nameEn: 'Graduated Cylinder-2' });
  assert.deepEqual(bothNames('Özel Ölçer'), { name: 'Özel Ölçer', nameEn: '' });
  assert.equal(instrumentName({ name: 'Özel', nameEn: '' }, 'en'), 'Özel');
});

test('devices fall into groups by name, or into the one chosen', () => {
  const of = (name, more = {}) => ({ name, nameEn: '', category: '', ...more });
  assert.equal(categoryOf(of('Elektrodinamik Sarsıcı')), 'Sarsıcılar');
  assert.equal(categoryOf(of('İKLİMLENDİRME KABİNİ')), 'İklimlendirme Kabinleri');
  assert.equal(categoryOf(of('Toz Kabini')), 'Diğer Test Kabinleri');
  assert.equal(categoryOf(of('', { nameEn: 'Data Logger' })), 'Veri Toplama Cihazları');
  assert.equal(categoryOf(of('Sıcaklık ve Nem Ölçer')), 'Sıcaklık ve Nem Ölçerler');
  assert.equal(categoryOf(of('Mezür-1')), 'Diğerleri');
  const list = [of('Mezür-1'), of('Mezür-2', { category: 'Cam' }), of('İvmeölçer')];
  assert.deepEqual(byCategory(list).map(([c, l]) => [c, l.length]), [['İvmeölçerler', 1], ['Cam', 1], ['Diğerleri', 1]]);
  assert.deepEqual(allCategories(list).slice(-2), ['Cam', 'Diğerleri']);
  const s = emptyState();
  const id = dispatch(s, { type: 'instrument/save', patch: { name: 'Mezür-1', category: ' Cam ' } });
  dispatch(s, { type: 'instrument/import', items: [{ name: 'Mezür-1', cal: '2028-01-01' }] });
  assert.deepEqual([s.instruments.length, s.instruments[0].id, s.instruments[0].category, s.instruments[0].cal], [1, id, 'Cam', '2028-01-01']);
});

test('device tables are found anywhere on the sheet, over gaps and side by side', () => {
  const head = ['Equipment Name ', 'Brand/Model ', 'Type/Serial Number ', 'Calibration Validity Date '];
  const rows = [null, [null, ...head, null, ...head], [null, 'Controller', 'A / 1', 77, 46423, null, 'Datalogger', 'B', 'X1', 'N/A', 'Oda 1'], null, [null, 'Accelerometer', 'C', '9', '01.02.2027'], [null, ...head], [null, 'Mezür-1', '-', '-', 47148]];
  const items = parseInstrumentWorkbook([{ name: 'S', rows }]);
  assert.deepEqual(items.map((i) => [i.nameEn, i.serial, i.cal, i.note]).sort(), [['Accelerometer', '9', '2027-02-01', ''], ['Controller', '77', '2027-02-05', ''], ['Datalogger', 'X1', null, 'Oda 1'], ['Graduated Cylinder-1', '', '2029-01-30', '']].sort());
});

test('a list read again updates dates and keeps names changed by hand', () => {
  const s = emptyState();
  const items = [{ name: 'İvmeölçer', nameEn: 'Accelerometer', brand: 'D', serial: '1', cal: '2027-01-01', note: '' }, { name: 'Mezür-1', nameEn: '', brand: '', serial: '', cal: null, note: '' }];
  assert.deepEqual(dispatch(s, { type: 'instrument/import', items }), { added: 2, updated: 0, same: 0 });
  const id = s.instruments[0].id;
  dispatch(s, { type: 'instrument/save', id, patch: { name: 'Benim adım' } });
  assert.deepEqual(dispatch(s, { type: 'instrument/import', items: [{ ...items[0], cal: '2028-01-01' }, items[1]] }), { added: 0, updated: 1, same: 1 });
  assert.equal(s.instruments[0].name, 'Benim adım');
  assert.equal(s.instruments[0].cal, '2028-01-01');
  const p = dispatch(s, { type: 'project/create', no: 1, name: 'P', folder: 'x' });
  dispatch(s, { type: 'project/update', id: p, patch: { instruments: [id, 'yok', id] } });
  assert.deepEqual(s.projects[0].instruments, [id]);
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s))).instruments, s.instruments);
  dispatch(s, { type: 'instrument/remove', id });
  assert.deepEqual(s.projects[0].instruments, []);
  assert.throws(() => dispatch(s, { type: 'instrument/save', patch: { brand: 'x' } }), /boş olamaz/);
});

test('XML and zip go through unchanged', () => {
  const xml = '<?xml version="1.0"?><w:a x="1 &gt; 2"><!-- not --><w:b/>a &amp; b <w:c y=\'2\'>ç</w:c></w:a>';
  assert.equal(writeXml(parseXml(xml)), xml);
  for (const bad of ['<a><b></a>', '<a>', '<a', 'x < y']) assert.throws(() => parseXml(bad), /bozuk/);
  const entries = new Map([['[Content_Types].xml', Buffer.from('a'.repeat(5000))], ['word/ş.bin', Buffer.from([1, 2, 3])], ['boş', Buffer.alloc(0)]]);
  assert.deepEqual([...readZip(writeZip(entries))], [...entries]);
  assert.throws(() => readZip(Buffer.from('zip değil')), /Word/);
});

test('captions follow the reports, in both languages', () => {
  const v = { name: 'Titreşim Testi', nameEn: 'Vibration Test' };
  assert.equal(captionOf(v, 'once', 'X-Ekseni'), 'X-Ekseni Titreşim Testi Öncesi');
  assert.equal(captionOf(v, 'sonra', 'X-Ekseni', 'en'), 'After X-Axis Vibration Test');
  assert.equal(captionOf(v, 'duzenek', 'Z-Ekseni'), 'Z-Ekseni Titreşim Test Düzeneği');
  assert.equal(captionOf(v, 'veri', 'Y-Ekseni (Kontrol İvmeölçeri)'), 'Y-Ekseni Titreşim Test Verisi (Kontrol İvmeölçeri)');
  assert.equal(captionOf(v, 'veri', 'Y-Ekseni (Kontrol İvmeölçeri)', 'en'), 'Y-Axis Vibration Test Data (Control Accelerometer)');
  assert.equal(captionOf({ name: 'Şok', nameEn: '' }, 'once', '', 'en'), 'Before [Şok]');
  assert.deepEqual(ordered([{ name: 'a' }, { name: 'b' }, { name: 'c' }], ['c', 'a']).map((f) => f.name), ['c', 'a', 'b']);
});

// A template as small as it can be, with the real ones' headings and tables.
const p = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const row = (...cells) => `<w:tr>${cells.map((c) => `<w:tc>${c ? p(c) : '<w:p/>'}</w:tc>`).join('')}</w:tr>`;
function template() {
  const labels = ['Müşterinin adı/adresi', 'İstek numarası', 'Numunenin adı ve tarifi', 'Raporun Sayfa Sayısı', 'Test Adı', 'Test Süresi', 'Test Standardı', 'Karar Kuralı'];
  const body = [
    `<w:tbl>${labels.map((l) => row(l, ':', '')).join('')}</w:tbl>`,
    `<w:tbl>${row('Kaşe', 'Yayımlandığı Tarih', 'Deney Sorumlusu', 'Onaylayan')}${row('', '', '', '')}</w:tbl>`,
    `<w:tbl>${row('Ekipman Adı', 'Marka', 'Seri', 'Tarih')}${row('', '', '', '')}${row('', '', '', '')}</w:tbl>`,
    ...['TESTLER', '...... TESTİ', 'TEST PROSEDÜRÜ', 'ÖRNEK METİN', 'TEST DÜZENEĞİ', 'TEST VERİSİ', '..... TESTİ', 'FOTOĞRAFLAR', 'ÖRNEK FOTO', 'SONUÇ', 'EKLER', 'ÖRNEK EK'].map(p),
  ].join('');
  const wrap = (tag, x) => Buffer.from(`<w:${tag} xmlns:w="w">${x}</w:${tag}>`);
  return writeZip(
    new Map([
      ['[Content_Types].xml', Buffer.from('<Types><Default Extension="xml" ContentType="application/xml"/></Types>')],
      ['word/document.xml', wrap('document', `<w:body>${body}<w:sectPr/></w:body>`)],
      ['word/_rels/document.xml.rels', Buffer.from('<Relationships></Relationships>')],
      ['word/header1.xml', wrap('hdr', `<w:tbl>${row('AB')}${row('000')}${row('00-00')}</w:tbl>`)],
    ]),
  );
}
const plain = (xml) => xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]*>/g, '');

test('a draft takes everything from the project and marks what is missing', async () => {
  const s = emptyState();
  dispatch(s, { type: 'instrument/import', items: [{ name: 'İvmeölçer', nameEn: 'Accelerometer', brand: 'D', serial: '42', cal: '2027-02-05' }] });
  const id = dispatch(s, { type: 'project/create', no: 1, name: 'Bir', folder: 'x' });
  const t1 = dispatch(s, { type: 'project/add-test', id, test: { name: 'Titreşim Testi', folder: 'A', standard: 'ISO 1', procedure: '{standart} uygulanır.\n• [ivme] ile {süre}', result: 'Kırık yok.', captions: { once: { 'x.jpg': 'X-Ekseni', 'y.jpg': 'Y-Ekseni' }, sonra: { 'x.jpg': 'X-Ekseni', 'y.jpg': 'Y-Ekseni' } } } });
  dispatch(s, { type: 'project/add-test', id, test: { name: 'Şok Testi', folder: 'B' } });
  dispatch(s, { type: 'project/update', id, patch: { report: 'akredite', info: { customer: 'A & B <Ltd>', reportNo: 'AR-1', issued: '05.03.2027' } } });
  const project = s.projects[0];
  const list = (...names) => names.map((name) => ({ name }));
  const r = await buildReport({
    template: template(),
    project,
    instruments: s.instruments,
    files: { [t1]: { veri: list('a.csv'), once: list('x.jpg', 'y.jpg'), sonra: list('x.jpg', 'y.jpg') } },
    pathOf: (t, g, n) => `${t.id}/${g}/${n}`,
    loadPicture: async (f) => (f.endsWith('.csv') ? null : { data: Buffer.from(f), ext: 'jpeg', width: 400, height: 300 }),
  });
  const zip = readZip(r.bytes);
  const xml = zip.get('word/document.xml').toString();
  parseXml(xml);
  const text = plain(xml);
  assert.match(text, /A &amp; B &lt;Ltd&gt;/);
  assert.match(text, /İvmeölçer\nD\n42\n05\.02\.2027/);
  assert.match(text, /TİTREŞİM TESTİ\nTEST PROSEDÜRÜ\nISO 1 uygulanır\.\n•\[ivme\] ile \[Test süresi\]/);
  assert.match(text, /ŞOK TESTİ\nTEST PROSEDÜRÜ\n\[Test prosedürü yazılmadı\]/);
  // Before and after of an axis stand together.
  assert.deepEqual(text.match(/FOTOĞRAF 5\.\d\. .*/g), ['FOTOĞRAF 5.1. X-Ekseni Titreşim Testi Öncesi', 'FOTOĞRAF 5.2. X-Ekseni Titreşim Testi Sonrası', 'FOTOĞRAF 5.3. Y-Ekseni Titreşim Testi Öncesi', 'FOTOĞRAF 5.4. Y-Ekseni Titreşim Testi Sonrası']);
  assert.ok(!/ÖRNEK/.test(text));
  // A result is never invented.
  assert.match(text, /SONUÇ\nTİTREŞİM TESTİ\nKırık yok\.\nŞOK TESTİ\n\[Test sonucu yazılmadı\]/);
  assert.equal(r.gaps.includes('İstek numarası'), true);
  assert.equal((xml.match(/w:highlight/g) ?? []).length >= r.gaps.length, true);
  assert.ok(r.warnings.some((w) => w.includes('a.csv')));
  assert.equal([...zip.keys()].filter((k) => k.startsWith('word/media/')).length, 4);
  assert.match(zip.get('[Content_Types].xml').toString(), /Extension="jpeg"/);
  const header = zip.get('word/header1.xml').toString();
  assert.match(plain(header), /AB\nAR-1\n03-27/);
  assert.match(header, /Calibri.*string="DRAFT"/);
  assert.ok(!/EKLER/.test(text));
  assert.match(xml, /<w:sectPr\/><\/w:body>/);
});

test('the axis of a chart is read from its caption', () => {
  assert.deepEqual(['X-Ekseni', 'y ekseni (Kontrol)', 'Z-Axis', 'X-Ekseni (X yönü)'].map((c) => axisOf(c)), ['X', 'Y', 'Z', 'X']);
  assert.deepEqual(['', undefined, 'Kontrol', 'Max Eksen', 'X, Y ve Z Eksenleri', 'X/Y/Z-Axis', 'XYZ Ekseni'].map((c) => axisOf(c)), Array(7).fill(null));
});

test('charts are paired step by step and what is missing is told', () => {
  const d = (...x) => x.map((detail) => ({ detail }));
  const said = (list) => list.map((p) => p.detail);
  const mixed = d('X-Ekseni 8.3 (İzleme İvmeölçeri)', 'X-Ekseni 8.4 Negatif (Kontrol İvmeölçeri)', 'X-Ekseni 8.3 (Kontrol İvmeölçeri)', 'X-Ekseni 8.4 Pozitif (Kontrol İvmeölçeri)');
  assert.deepEqual(said(chartOrder(mixed)), ['X-Ekseni 8.3 (Kontrol İvmeölçeri)', 'X-Ekseni 8.3 (İzleme İvmeölçeri)', 'X-Ekseni 8.4 Pozitif (Kontrol İvmeölçeri)', 'X-Ekseni 8.4 Negatif (Kontrol İvmeölçeri)']);
  // Two that say the same are not moved.
  const same = d('X-Ekseni (İzleme İvmeölçeri)', 'X-Ekseni (Kontrol İvmeölçeri)', 'X-Ekseni (İzleme İvmeölçeri)');
  assert.equal(chartOrder(same), same);
  assert.deepEqual(chartGaps(d('X-Ekseni (Kontrol İvmeölçeri)', 'Y-Ekseni Pozitif', 'Z-Ekseni Pozitif', 'Z-Ekseni Negatif', 'Monitoring Accelerometer, Ratio to Control')), ['kontrol ivmeölçeri grafiği yok', 'X-Ekseni: izleme ivmeölçeri grafiği yok', 'Y-Ekseni: negatif yön grafiği yok']);
  assert.deepEqual(chartGaps(d('', 'X-Ekseni')), []);
  assert.equal(captionOf({ name: 'Şok Testi', nameEn: 'Shock Test' }, 'veri', 'X-Ekseni (Kontrol İvmeölçerleri)', 'en'), 'X-Axis Shock Test Data (Control Accelerometers)');
});

test('the report has room for four photos: every test, before and after, every axis', () => {
  const item = (test, group, detail) => ({ test, group, detail });
  const all = ['a', 'b'].flatMap((t) => ['X', 'Y', 'Z'].flatMap((x) => ['once', 'sonra'].map((g) => item(t, g, x))));
  const four = pickPhotos(all);
  assert.equal(four.length, 4);
  assert.deepEqual([new Set(four.map((x) => x.test)).size, new Set(four.map((x) => x.group)).size, new Set(four.map((x) => x.detail)).size], [2, 2, 3]);
  assert.deepEqual(four, all.filter((x) => four.includes(x)));
  assert.equal(new Set(four.map((x) => x.test + x.group)).size, 4);
  assert.equal(pickPhotos(all.slice(0, 3)).length, 3);
});

test('photos left out are told and not kept in the file', async () => {
  const s = emptyState();
  const id = dispatch(s, { type: 'project/create', no: 1, name: 'Bir', folder: 'x' });
  const t = dispatch(s, { type: 'project/add-test', id, test: { name: 'Şok Testi', folder: 'A' } });
  const six = ['1', '2', '3', '4', '5', '6'].map((n) => ({ name: `${n}.jpg` }));
  const r = await buildReport({ template: template(), project: s.projects[0], instruments: [], files: { [t]: { once: six, veri: [{ name: '6.jpg' }] } }, pathOf: (_t, _g, n) => n, loadPicture: async (f) => ({ data: Buffer.from(f), ext: 'jpeg', width: 4, height: 3 }) });
  const zip = readZip(r.bytes);
  const xml = zip.get('word/document.xml').toString();
  const rels = zip.get('word/_rels/document.xml.rels').toString();
  assert.deepEqual(plain(xml).match(/FOTOĞRAF 5\.\d/g), ['FOTOĞRAF 5.1', 'FOTOĞRAF 5.2', 'FOTOĞRAF 5.3', 'FOTOĞRAF 5.4']);
  const used = [...xml.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]);
  // The sixth photo is left out, but the same picture is a chart too.
  assert.equal(new Set(used).size, 5);
  for (const x of used) assert.ok(zip.has(`word/${new RegExp(`Id="${x}"[^>]*Target="([^"]+)"`).exec(rels)[1]}`));
  assert.equal([...zip.keys()].filter((k) => k.startsWith('word/media/')).length, 5);
  assert.ok(r.warnings.some((w) => /6 fotoğraftan 4 tanesi/.test(w)));
});

test('charts stand axis by axis, the shaker follows the devices, old calibrations are told', async () => {
  const draft = async (report, names, captions) => {
    const s = emptyState();
    dispatch(s, { type: 'instrument/import', items: names.map((name, i) => ({ name, nameEn: name, brand: 'D', serial: String(i), cal: i ? '2028-01-01' : '2027-03-01' })) });
    const id = dispatch(s, { type: 'project/create', no: 1, name: 'Bir', folder: 'x' });
    const t = dispatch(s, { type: 'project/add-test', id, test: { name: 'Titreşim Testi', nameEn: 'Vibration Test', folder: 'A', procedure: 'Elektrodinamik Sarsıcı ile.', procedureEn: 'On an electrodynamic shaker.', captions: { veri: captions } } });
    dispatch(s, { type: 'project/update', id, patch: { report, info: { tested: '01.03.2027 - 02.03.2027' } } });
    const r = await buildReport({
      template: template(),
      project: s.projects[0],
      instruments: s.instruments,
      files: { [t]: { veri: ['a', 'b', 'c', 'd'].map((x) => ({ name: `${x}.png` })) } },
      pathOf: (_t, _g, n) => n,
      loadPicture: async (f) => ({ data: Buffer.from(f), ext: 'png', width: 400, height: 300 }),
    });
    const xml = readZip(r.bytes).get('word/document.xml').toString();
    parseXml(xml);
    return { ...r, xml, text: plain(xml) };
  };
  const captions = { 'a.png': 'Y-Ekseni', 'b.png': 'X-Ekseni', 'c.png': 'Y-Ekseni' };
  const tr = await draft('akredite', ['Servohidrolik Sarsıcı'], captions);
  assert.deepEqual(tr.text.match(/^([XYZ]-Ekseni Titreşim Test Verisi$|ŞEKİL 4\.1\.3\.[\d.]+(?=\. ))/gm), ['ŞEKİL 4.1.3.1', 'Y-Ekseni Titreşim Test Verisi', 'ŞEKİL 4.1.3.1.1', 'ŞEKİL 4.1.3.1.2', 'X-Ekseni Titreşim Test Verisi', 'ŞEKİL 4.1.3.2.1']);
  assert.match(tr.text, /Servohidrolik Sarsıcı ile\./);
  assert.ok(tr.warnings.some((w) => /Kalibrasyonu testten önce bitmiş: Servo/.test(w)));
  assert.ok(tr.warnings.some((w) => /“-” yazıldı/.test(w)));
  const en = await draft('non-accredited', ['Servohidrolik Sarsıcı'], captions);
  assert.match(en.text, /servohydraulic shaker/);
  assert.match(en.text, /^Y-Axis Vibration Test Data$/m);
  assert.match(en.text, /\[Test duration\]/);
  assert.ok(!en.gaps.some((g) => /eklenmedi|yazılmadı|numarası/.test(g)), en.gaps.join());
  // The next chapter starts a page by itself: a break on a line of its own could
  // fall on an empty page.
  assert.ok(!/w:type="page"/.test(tr.xml));
  // With both kinds the text stays; no axis named, no headings.
  const two = await draft('akredite', ['Servohidrolik Sarsıcı', 'Elektrodinamik Sarsıcı'], {});
  assert.match(two.text, /Elektrodinamik Sarsıcı ile\./);
  assert.ok(two.warnings.some((w) => /İki tür sarsıcı/.test(w)));
  assert.ok(!/^[XYZ]-Ekseni/m.test(two.text));
});

test('a file that is not the template is refused', async () => {
  const s = emptyState();
  dispatch(s, { type: 'project/create', no: 1, name: 'Bir', folder: 'x' });
  const args = { project: s.projects[0], instruments: [], files: {}, pathOf: () => '', loadPicture: async () => null };
  await assert.rejects(buildReport({ ...args, template: Buffer.from('x') }), /Word/);
  const other = writeZip(new Map([['word/document.xml', Buffer.from('<w:document><w:body><w:p/></w:body></w:document>')], ['word/_rels/document.xml.rels', Buffer.from('<Relationships></Relationships>')], ['[Content_Types].xml', Buffer.from('<Types/>')]]));
  await assert.rejects(buildReport({ ...args, template: other }), /başlıklar yok/);
});
