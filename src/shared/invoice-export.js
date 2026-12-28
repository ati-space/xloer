// The invoices as an Excel workbook: "Özet", one row per project, and
// "Faturalar", the project blocks as the laboratory's own sheet has them
// (see invoice-import.js, which reads this file back). Returns the parts of
// the .xlsx, name -> XML; the caller zips them.

import { billingYear, dateRangeLabel, invoiceTitle, lastTestDate, rowDays, shiftLabel, sortedRows, totalAmount } from './invoices.js';
import { customerOf } from './customers.js';

// Characters XML has no way to hold are dropped.
const esc = (s) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// cellXfs in styles.xml, by place.
const S = { plain: 0, head: 1, text: 2, date: 3, amount: 4, title: 5, total: 6, number: 7, wrap: 8 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="4" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/><xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
</styleSheet>`;

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const letter = (c) => String.fromCharCode(65 + c);
const serial = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000) + 25569;

// v: text, number, { date } or { sum, value } (a formula with its result).
function cell(ref, v, style) {
  if (v == null || v === '') return `<c r="${ref}" s="${style}"/>`;
  if (typeof v === 'number') return `<c r="${ref}" s="${style}"><v>${v}</v></c>`;
  if (v.date) return `<c r="${ref}" s="${style}"><v>${serial(v.date)}</v></c>`;
  if (v.sum) return `<c r="${ref}" s="${style}"><f>${v.sum}</f><v>${v.value}</v></c>`;
  // Always as text: a name starting with "=" stays a name.
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

const rowXml = (n, cells) => `<row r="${n}">${cells.map(([c, v, style]) => cell(`${letter(c)}${n}`, v, style)).join('')}</row>`;

const sheet = (widths, rows, { frozen = false, filter = '', merges = [] } = {}) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet ${NS}><sheetViews><sheetView workbookViewId="0">${frozen ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('')}</cols><sheetData>${rows.join('')}</sheetData>${filter ? `<autoFilter ref="${filter}"/>` : ''}${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}</worksheet>`;

const firstTestDate = (inv) => inv.rows.reduce((min, r) => (r.start && (!min || r.start < min) ? r.start : min), null);

function summarySheet(invoices) {
  const heads = ['No', 'Proje Kodu', 'Müşteri', 'Proje', 'Rapor No', 'Yıl', 'İlk Gün', 'Son Gün', 'Test Günü', 'Vardiya', 'Tutar (€)', 'Açıklama'];
  const rows = [rowXml(1, heads.map((h, c) => [c, h, S.head]))];
  for (const inv of invoices) {
    const days = inv.rows.reduce((n, r) => n + rowDays(r), 0);
    const [first, last] = [firstTestDate(inv), lastTestDate(inv)];
    rows.push(
      rowXml(rows.length + 1, [
        [0, inv.no || null, S.number],
        [1, inv.code, S.text],
        [2, customerOf(inv), S.text],
        [3, inv.title, S.text],
        [4, inv.ref, S.text],
        [5, billingYear(inv), S.number],
        [6, first && { date: first }, S.date],
        [7, last && { date: last }, S.date],
        [8, days || null, S.number],
        [9, days ? days * 3 : null, S.number],
        [10, inv.amount, S.amount],
        [11, inv.notes, S.wrap],
      ]),
    );
  }
  const end = rows.length;
  rows.push(rowXml(end + 1, [[9, 'Toplam', S.title], [10, end > 1 ? { sum: `SUM(K2:K${end})`, value: totalAmount(invoices) } : 0, S.total]]));
  return sheet([7, 17, 22, 52, 26, 8, 12, 12, 11, 10, 14, 48], rows, { frozen: true, filter: `A1:L${Math.max(end, 1)}` });
}

function blocksSheet(invoices) {
  const rows = [];
  const merges = [];
  let n = 1;
  const add = (cells) => rows.push(rowXml(n++, cells));
  for (const inv of invoices) {
    merges.push(`B${n}:F${n}`);
    add([[0, 'No', S.head], [1, invoiceTitle(inv), S.title], ...[2, 3, 4, 5].map((c) => [c, null, S.title])]);
    merges.push(`B${n}:C${n}`);
    add([[0, inv.no || null, S.number], [1, 'Proje Kodu', S.head], [2, null, S.head], [3, inv.code, S.head], [4, null, S.head], [5, null, S.head]]);
    add([[1, 'Test', S.head], [2, 'Test Sistemi', S.head], [3, 'Test Tarihi', S.head], [4, 'Gün / Vardiya', S.head], [5, null, S.head]]);
    for (const r of sortedRows(inv)) add([[1, r.test, S.text], [2, r.device, S.text], [3, dateRangeLabel(r), S.text], [4, shiftLabel(r), S.text], [5, null, S.text]]);
    if (inv.amount != null) add([[3, 'Toplam Kesilen Fatura (€)', S.title], [4, null, S.title], [5, inv.amount, S.total]]);
    n += 2;
  }
  return sheet([7, 34, 40, 28, 15, 15], rows, { merges });
}

const relType = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export function invoiceWorkbookParts(invoices) {
  const part = (type) => `application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml`;
  return new Map([
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${part('sheet.main')}"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${part('worksheet')}"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${part('worksheet')}"/><Override PartName="/xl/styles.xml" ContentType="${part('styles')}"/></Types>`,
    ],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relType}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS}><sheets><sheet name="Özet" sheetId="1" r:id="rId1"/><sheet name="Faturalar" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Özet!$A$1:$L$${Math.max(invoices.length + 1, 1)}</definedName></definedNames></workbook>`],
    [
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relType}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relType}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${relType}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', summarySheet(invoices)],
    ['xl/worksheets/sheet2.xml', blocksSheet(invoices)],
  ]);
}
