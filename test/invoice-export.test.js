import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { dispatch, emptyState } from '../src/shared/store.js';
import { invoiceWorkbookParts } from '../src/shared/invoice-export.js';
import { parseInvoiceWorkbook } from '../src/shared/invoice-import.js';
import { readWorkbook } from '../src/shared/xlsx.js';
import { writeZip } from '../src/main/zip.js';

const read = (invoices) => readWorkbook(new Uint8Array(writeZip(invoiceWorkbookParts(invoices))), (d) => zlib.inflateRawSync(d));

const invoice = (x) => ({ no: 1, code: 'P26-0001-0001', title: 'ACME Titreşim Testi', ref: 'TEST260101ACM01REV0', amount: 1500.5, year: null, customer: 'ACME', notes: '', rows: [], dismissed: [], ...x });
const row = (test, device, start, end = null) => ({ id: test + start, test, device, start, end });

test('an exported workbook reads back as the same projects', async () => {
  const list = [
    invoice({ rows: [row('Titreşim Testi', '70kN Sarsıcı', '2026-12-23', '2026-12-25'), row('Şok & <Darbe> Testi', '"49kN"', '2026-12-26')] }),
    invoice({ no: 2, code: 'P26-0002-0002', title: 'ÖRNEK Yağmur Testi', ref: '', amount: null, rows: [row('Yağmur Testi', 'Kabin', '2026-01-05')] }),
    invoice({ no: 3, code: 'P26-0003-0003', title: 'Testi olmayan', ref: 'TEST1', amount: 0, notes: 'iki\nsatır' }),
  ];
  const sheets = await read(list);
  assert.deepEqual(sheets.map((s) => s.name), ['Özet', 'Faturalar']);
  const back = parseInvoiceWorkbook(sheets);
  assert.deepEqual(
    back.map((p) => [p.no, p.code, p.title, p.ref, p.amount, p.rows.map((r) => [r.test, r.device, r.start, r.end])]),
    list.map((p) => [p.no, p.code, p.title, p.ref, p.amount, p.rows.map((r) => [r.test, r.device, r.start, r.end])]),
  );
  const [head, first] = sheets[0].rows;
  const line = Object.fromEntries(head.map((h, i) => [h, first[i]]));
  assert.deepEqual([line['Müşteri'], line['Yıl'], line['Test Günü'], line['Vardiya'], line['Tutar (€)']], ['ACME', 2026, 4, 12, 1500.5]);
  assert.equal(sheets[0].rows.at(-1)[10], 1500.5);
});

test('importing an export changes nothing', async () => {
  const s = emptyState();
  const projects = [{ no: 7, code: 'P26-0007-0007', title: 'ACME Titreşim Testi', ref: 'TEST260101ACM01REV0', amount: 700, rows: [{ test: 'Titreşim Testi', device: '70kN Sarsıcı', start: '2026-03-01', end: '2026-03-02' }] }];
  dispatch(s, { type: 'invoice/import', projects });
  const brief = () => s.invoices.map((i) => [i.no, i.code, i.title, i.ref, i.amount, i.customer, i.year, i.rows.map((r) => [r.test, r.device, r.start, r.end])]);
  const before = brief();
  const r = dispatch(s, { type: 'invoice/import', projects: parseInvoiceWorkbook(await read(s.invoices)) });
  assert.deepEqual([r.created, r.updated], [0, 1]);
  assert.deepEqual(brief(), before);
});

test('text is never a formula and odd characters do not break the file', async () => {
  const parts = invoiceWorkbookParts([invoice({ title: '=1+1 \u0001\u000b', notes: '=HYPERLINK("x")' })]);
  assert.ok(!/<f>(?!SUM\()/.test(parts.get('xl/worksheets/sheet1.xml')));
  for (const xml of parts.values()) assert.ok(!/[\u0000-\u0008\u000b\u000c]/.test(xml));
});
