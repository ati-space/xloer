// Draft reports: fills in the laboratory's own Word template (Akredite, Akredite
// Olmayan, Accredited, Non-Accredited) from a project. The template keeps its
// headers, numbering and styles; only its blanks and sample paragraphs change.
//
// Nothing is made up: what the project does not say stands in the draft as a
// yellow [gap], and results are only what was written for the test.

import { fillValues, standardEn, valueEn } from '../shared/test-values.js';
import { DRAFT_MARK, REPORT_FIELDS, folderSafe, reportLang } from '../shared/projects.js';
import { calState, dayText, instrumentName, parseDay } from '../shared/instruments.js';
import { all, escapeXml, kid, kids, parseXml, unescapeXml, writeXml } from '../shared/xml.js';
import { readZip, writeZip } from './zip.js';

const EMU_PER_TWIP = 635;
// Between the page's margins in all four templates.
const TEXT_WIDTH = 10200;

export const reportFileName = (project, kind) => `${folderSafe(project.info.reportNo || project.name)} - ${kind.label} - ${DRAFT_MARK}.docx`;

// ---------------------------------------------------------------- words

const WORDS = {
  tr: { figure: 'ŞEKİL', photo: 'FOTOĞRAF', decision: 'Karar kuralı uygulanmamıştır.', na: 'N/A' },
  en: { figure: 'FIGURE', photo: 'PICTURE', decision: 'Decision rule was not performed.', na: 'N/A' },
};

// What is missing, said in the language of the report.
const GAP_EN = {
  'Rapor numarası': 'Report number',
  'Rapor no': 'Report number',
  'İstek numarası': 'Order number',
  'Müşterinin adı / adresi': 'Customer name / address',
  'Numunenin adı ve tarifi': 'Name and description of the sample',
  'Modeli / tipi': 'Model / type',
  'Seri numarası': 'Serial number',
  'Numune ebatları': 'Sample dimensions',
  'Numunenin kabul tarihi': 'Date of receipt of the sample',
  'Deneyin yapıldığı tarih': 'Date of test',
  'Yayımlandığı tarih': 'Date of issue',
  'Çevresel koşullar': 'Ambient conditions',
  'Deney sorumlusu': 'Person in charge of the test',
  'Test adı': 'Test name',
  'Test süresi': 'Test duration',
  'Test standardı': 'Test standard',
  'Gerçekleşen test': 'Test performed',
  'Feragat beyanı': 'Disclaimer',
  'Cihaz seçilmedi': 'No equipment selected',
  'AA-YY': 'MM-YY',
  'Test prosedürü yazılmadı': 'Test procedure not written',
  'Test düzeneği fotoğrafı eklenmedi': 'Test setup photo not added',
  'Test verisi grafiği eklenmedi': 'Test data chart not added',
  'Projeye test eklenmedi': 'No test added to the project',
  'Test sonucu yazılmadı': 'Test result not written',
};
const gapText = (what, lang) => `[${(lang === 'en' && GAP_EN[what]) || what}]`;

const upper = (s, lang) => s.toLocaleUpperCase(lang === 'en' ? 'en' : 'tr');

// "X-Ekseni", "Pozitif" … as written on the photo, for an English report.
const DETAIL_EN = [
  [/\b([XYZ])[\s-]*Eksen(i)?(?![a-zçğıöşü])/gi, '$1-Axis'],
  [/Kontrol İvmeölçerleri/gi, 'Control Accelerometers'],
  [/İzleme İvmeölçerleri/gi, 'Monitoring Accelerometers'],
  [/Kontrol İvmeölçeri/gi, 'Control Accelerometer'],
  [/İzleme İvmeölçeri/gi, 'Monitoring Accelerometer'],
  [/Pozitif/gi, 'Positive'],
  [/Negatif/gi, 'Negative'],
  [/Yüzey/gi, 'Side'],
  [/Düşük Sıcaklık/gi, 'Low Temperature'],
  [/Yüksek Sıcaklık/gi, 'High Temperature'],
];
const detailEn = (s) => DETAIL_EN.reduce((t, [re, to]) => t.replace(re, to), s);

// "X-Ekseni" + "Titreşim Testi" -> "X-Ekseni Titreşim Testi Öncesi"; what is
// in brackets goes last: "(Kontrol İvmeölçeri)".
export function captionOf(test, group, detail = '', lang = 'tr') {
  const [, lead, tail] = /^(.*?)\s*(\([^()]*\))?$/.exec((lang === 'en' ? detailEn(detail) : detail).trim()) ?? [null, detail, ''];
  const join = (...x) => x.filter(Boolean).join(' ');
  if (lang === 'en') {
    const name = test.nameEn || `[${test.name}]`;
    const what = { once: join('Before', lead, name), sonra: join('After', lead, name), duzenek: join(lead, name, 'Setup'), veri: join(lead, name, 'Data'), profil: join(lead, name, 'Profile') };
    return join(what[group], tail);
  }
  const short = test.name.replace(/Testi$/i, 'Test');
  const what = { once: join(lead, test.name, 'Öncesi'), sonra: join(lead, test.name, 'Sonrası'), duzenek: join(lead, short, 'Düzeneği'), veri: join(lead, short, 'Verisi'), profil: join(lead, short, 'Profili') };
  return join(what[group], tail);
}

// "X-Ekseni …" or "X-Axis …" -> 'X'; null when the caption names no axis, or
// more than one ("X, Y ve Z Eksenleri").
export const axisOf = (detail = '') => {
  if (!/(?<![\p{L}\d])[XYZ][\s-]*(?:Eksen|Axis|Axes)/iu.test(detail)) return null;
  const named = unique([...detail.matchAll(/(?<![\p{L}\d])[XYZ](?![\p{L}\d])/giu)].map((m) => m[0].toUpperCase()));
  return named.length === 1 ? named[0] : null;
};

// Which way and from which accelerometer a chart is, by its caption: 0, 1, or
// -1 when it does not say.
const DIRECTION = [/(?<!\p{L})(pozitif|positive)(?!\p{L})/iu, /(?<!\p{L})(negatif|negative)(?!\p{L})/iu];
const CHANNEL = [/(?<!\p{L})(kontrol|control)(?!\p{L})/iu, /(?<!\p{L})([İi]zleme|monitoring)(?!\p{L})/iu];
const directionOf = (d) => DIRECTION.findIndex((re) => re.test(d));
// "Monitoring Accelerometer, Ratio to Control" is a monitoring one.
const channelOf = (d) => (CHANNEL[1].test(d) ? 1 : CHANNEL[0].test(d) ? 0 : -1);
const alike = (pics) => new Set(pics.map((p) => p.detail)).size < pics.length;

// Charts step by step as first met, in each the positive way first and the
// control accelerometer before the monitoring one. Left as they are when two
// say the same: one could end up under another step.
export function chartOrder(pics) {
  if (alike(pics)) return pics;
  const step = (d) => [...DIRECTION, ...CHANNEL].reduce((t, re) => t.replace(re, ''), d).replace(/\([^()]*\)/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
  const steps = [...new Set(pics.map((p) => step(p.detail)))];
  const key = (p, i) => [steps.indexOf(step(p.detail)), directionOf(p.detail), channelOf(p.detail), i];
  return pics
    .map((p, i) => [key(p, i), p])
    .sort(([a], [b]) => a.map((x, i) => x - b[i]).find(Boolean) ?? 0)
    .map(([, p]) => p);
}

// The other half that is missing: a way or an accelerometer, axis by axis.
export function chartGaps(pics) {
  const out = [];
  for (const axis of [null, ...unique(pics.map((p) => axisOf(p.detail)))]) {
    const part = pics.filter((p) => axisOf(p.detail) === axis).map((p) => p.detail);
    const at = axis ? `${axis}-Ekseni: ` : '';
    const way = (n) => part.some((d) => directionOf(d) === n);
    const from = (n) => part.some((d) => channelOf(d) === n);
    if (way(0) !== way(1)) out.push(`${at}${way(0) ? 'negatif' : 'pozitif'} yön grafiği yok`);
    if (from(0) !== from(1)) out.push(`${at}${from(0) ? 'izleme' : 'kontrol'} ivmeölçeri grafiği yok`);
  }
  return out;
}

// The few photos the report has room for: every test first, then before and
// after, then both of each test, then every axis. They keep their order.
export const MAX_PHOTOS = 4;
export function pickPhotos(items, max = MAX_PHOTOS) {
  const picked = new Set();
  const fresh = (x, key) => ![...picked].some((y) => key(y) === key(x));
  while (picked.size < Math.min(max, items.length)) {
    const score = (x) => 8 * fresh(x, (y) => y.test) + 4 * fresh(x, (y) => y.group) + 2 * fresh(x, (y) => `${y.test} ${y.group}`) + fresh(x, (y) => y.detail);
    const left = items.filter((x) => !picked.has(x));
    picked.add(left.reduce((best, x) => (score(x) > score(best) ? x : best)));
  }
  return items.filter((x) => picked.has(x));
}

// Hand order first, then the rest as listed.
export function ordered(files, order = []) {
  const at = (f) => (order.includes(f.name) ? order.indexOf(f.name) : order.length);
  return [...files].sort((a, b) => at(a) - at(b));
}

// ---------------------------------------------------------------- Word pieces

const W = (n, a = '', c = []) => ({ n: `w:${n}`, a, c });
const val = (n, v) => W(n, ` w:val="${v}"`);
// The empty line a table needs before what follows it.
const spacer = () => W('p', '', [W('pPr', '', [W('spacing', ' w:before="0" w:after="120"')])]);
const clone = (node) => (typeof node === 'string' ? node : { n: node.n, a: node.a, c: node.c.map(clone) });
const attr = (node, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(node?.a ?? '')?.[1] ?? null;
const isBreak = (x) => x.n === 'w:br' && attr(x, 'w:type') === 'page';

// Page breaks as a setting of the heading after them. As a line of its own a
// break that no longer fits on a full page would leave an empty one.
function tidyBreaks(body) {
  const blank = (x) => x?.n === 'w:p' && !textOf(x) && !['w:drawing', 'w:pict', 'w:object', 'w:sectPr', 'w:br'].some((n) => all(x, n).length);
  const own = (x) => x.n === 'w:p' && !textOf(x) && all(x, 'w:br').length > 0 && all(x, 'w:br').every(isBreak) && !['w:drawing', 'w:pict', 'w:object', 'w:sectPr'].some((n) => all(x, n).length);
  // A break in the heading itself, before its words.
  const inside = (x) => {
    if (x.n !== 'w:p' || !textOf(x)) return false;
    const parts = all(x, 'w:r').flatMap((r) => r.c.filter((y) => isBreak(y) || (y.n === 'w:t' && y.c.join('').trim())));
    return parts.length > 0 && isBreak(parts[0]) && parts.filter(isBreak).length === 1;
  };
  for (let i = 1; i < body.c.length; i++) {
    const next = own(body.c[i]) ? body.c[i + 1] : inside(body.c[i]) ? body.c[i] : null;
    if (next?.n !== 'w:p' || !textOf(next)) continue;
    if (next === body.c[i]) for (const r of all(next, 'w:r')) r.c = r.c.filter((x) => !isBreak(x));
    let from = i;
    while (from > 0 && blank(body.c[from - 1])) from--;
    body.c.splice(from, body.c.indexOf(next) - from);
    let pPr = kid(next, 'w:pPr');
    if (!pPr) next.c.unshift((pPr = W('pPr')));
    if (!kid(pPr, 'w:pageBreakBefore')) pPr.c.splice(pPr.c.filter((x) => ['w:pStyle', 'w:keepNext', 'w:keepLines'].includes(x.n)).length, 0, W('pageBreakBefore'));
    i = body.c.indexOf(next);
  }
}

function textOf(node) {
  return unescapeXml(all(node, 'w:t').map((t) => t.c.join('')).join(''))
    .replace(/\s+/g, ' ')
    .trim();
}

const inOrder = (props) => props.sort((a, b) => RPR_ORDER.indexOf(a.n) - RPR_ORDER.indexOf(b.n));

// [Bracketed] parts are what is still missing: marked yellow and counted.
function makeRuns(text, rPr, gaps) {
  return text
    .split(/(\[[^\][]*\])/)
    .filter(Boolean)
    .map((part) => {
      const gap = part.startsWith('[') && part.endsWith(']');
      if (gap) gaps.push(part.slice(1, -1));
      const props = W('rPr', '', (rPr?.c ?? []).filter((x) => !['w:i', 'w:iCs', 'w:highlight'].includes(x.n)).map(clone));
      if (gap) props.c = inOrder([...props.c, val('highlight', 'yellow')]);
      return W('r', '', [props, W('t', ' xml:space="preserve"', [escapeXml(part)])]);
    });
}

// The paragraph with this text in place of its own, in the same style.
function setText(p, text, gaps, { bold = null } = {}) {
  const pPr = kid(p, 'w:pPr');
  const run = all(p, 'w:r').find((r) => all(r, 'w:t').some((t) => t.c.join('').trim()));
  const rPr = clone(kid(run ?? W('r'), 'w:rPr') ?? (pPr && kid(pPr, 'w:rPr')) ?? W('rPr'));
  if (bold === false) rPr.c = rPr.c.filter((x) => x.n !== 'w:b');
  p.c = [...(pPr ? [pPr] : []), ...makeRuns(text, rPr, gaps)];
  return p;
}

const ARIAL = W('rFonts', ' w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"');
const RPR = (size, bold = false) => W('rPr', '', [ARIAL, ...(bold ? [W('b')] : []), val('sz', size), val('szCs', size)]);

function para(text, gaps, { bullet = false, center = false, size = 22, bold = false, italic = false, keep = false, before = 60, after = 60 } = {}) {
  const pPr = W('pPr', '', [
    ...(keep ? [W('keepNext')] : []),
    W('spacing', ` w:before="${before}" w:after="${after}"`),
    ...(bullet ? [W('ind', ' w:left="567" w:hanging="283"')] : []),
    ...(center ? [val('jc', 'center')] : []),
  ]);
  const runs = makeRuns(text, RPR(size, bold), gaps);
  if (italic) for (const r of runs) kid(r, 'w:rPr').c.splice(bold ? 2 : 1, 0, W('i'));
  if (bullet) runs.unshift(W('r', '', [RPR(size), W('t', '', ['•']), W('tab')]));
  return W('p', '', [pPr, ...runs]);
}

// Free text: a line each, "• …" or "- …" as a bullet.
const paragraphs = (text, gaps) =>
  text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
      const m = /^\s*(?:•|[-–*]\s)\s*(.*)$/.exec(l);
      return m ? para(m[1], gaps, { bullet: true }) : para(l.trim(), gaps);
    });

function picture(id, rel, pic, maxW, maxH) {
  const scale = Math.min((maxW * EMU_PER_TWIP) / pic.width, (maxH * EMU_PER_TWIP) / pic.height);
  const cx = Math.round(pic.width * scale);
  const cy = Math.round(pic.height * scale);
  // As text: these namespaces are declared where they are used.
  return W('r', '', [
    W('drawing', '', [
      `<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Resim ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${rel}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline>`,
    ]),
  ]);
}

// Framed pictures with their captions under them, some to a row.
function pictureTable(items, columns, rows) {
  const col = Math.floor(TEXT_WIDTH / columns);
  const edge = (n) => W(n, ' w:val="single" w:sz="4" w:space="0" w:color="auto"');
  const cell = (c) => W('tc', '', [W('tcPr', '', [W('tcW', ` w:w="${col}" w:type="dxa"`), val('vAlign', 'center')]), ...(c ?? [W('p')])]);
  const trs = [];
  for (let i = 0; i < items.length; i += columns) {
    const row = items.slice(i, i + columns).map((x) => x(col - 240, rows));
    while (row.length < columns) row.push(null);
    trs.push(W('tr', '', [W('trPr', '', [W('cantSplit')]), ...row.map(cell)]));
  }
  return W('tbl', '', [
    W('tblPr', '', [W('tblW', ` w:w="${col * columns}" w:type="dxa"`), W('tblBorders', '', ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge)), W('tblLayout', ' w:type="fixed"')]),
    W('tblGrid', '', Array.from({ length: columns }, () => W('gridCol', ` w:w="${col}"`))),
    ...trs,
  ]);
}

// ---------------------------------------------------------------- the blanks

// The label of a row in the first pages' tables, in either language.
const LABELS = [
  ['customer', /^(müşterinin adı|customer name)/i],
  ['orderNo', /^(İstek numarası|order no)/i],
  ['sample', /^(numunenin adı|name and identity)/i],
  ['received', /^(numunenin kabul|the date of receipt)/i],
  ['tested', /^(deneyin yapıldığı|date of test)/i],
  ['pages', /^(raporun sayfa|number of pages)/i],
  ['model', /^(modeli|model)/i],
  ['trade', /^(ticari|trade name)/i],
  ['cls', /^(sınıf|class$)/i],
  ['category', /^(kategori|categories)/i],
  ['size', /^(numune ebatları|sample dimensions)/i],
  ['serial', /^(seri numarası|serial number)/i],
  ['testName', /^(test adı|test name)/i],
  ['duration', /^(test süresi|test time)/i],
  ['standard', /^(test standardı|testing standard)/i],
  ['performed', /^(gerçekleşen test|test performed)/i],
  ['remarks', /^(açıklamalar|information)/i],
  ['ambient', /^(çevresel koşullar|ambient)/i],
  ['uncertainty', /^(ölçüm belirsizliği|measurement uncertainty)/i],
  ['decision', /^(karar kuralı|decision rule)/i],
  ['disclaimer', /^(feragat|disclaimer)/i],
  ['attendees', /^(teste katılanlar|attendees)/i],
];

const unique = (list) => [...new Set(list.filter(Boolean))];

const standardOf = (test, lang) => (lang === 'en' ? standardEn(test.standard) : test.standard) || gapText('Test standardı', lang);
const durationOf = (test, lang) => (lang === 'en' ? valueEn(test.duration) : test.duration);

function fieldValues(project, lang) {
  const out = {};
  for (const f of REPORT_FIELDS) out[f.key] = project.info[f.key] || (f.must ? gapText(f.label, lang) : '-');
  const names = project.tests.map((t) => (lang === 'en' ? t.nameEn || `[${t.name}]` : t.name));
  const std = (t) => standardOf(t, lang);
  out.testName = names.join(', ') || gapText('Test adı', lang);
  out.duration = project.tests.map((t, i) => `${names[i]} / ${durationOf(t, lang) || gapText('Test süresi', lang)}`).join('\n') || gapText('Test süresi', lang);
  out.standard = unique(project.tests.map(std)).join('\n') || gapText('Test standardı', lang);
  out.performed = project.tests.map((t, i) => `${names[i]} / ${std(t)}`).join('\n') || gapText('Gerçekleşen test', lang);
  out.decision = WORDS[lang].decision;
  return out;
}

// NUMPAGES: Word counts them itself.
function pageCount(rPr) {
  const part = (x) => W('r', '', [clone(rPr), x]);
  return [
    part(W('fldChar', ' w:fldCharType="begin" w:dirty="true"')),
    part(W('instrText', ' xml:space="preserve"', [' NUMPAGES '])),
    part(W('fldChar', ' w:fldCharType="separate"')),
    part(W('t', '', ['–'])),
    part(W('fldChar', ' w:fldCharType="end"')),
  ];
}

function fillCell(cell, text, gaps) {
  const first = kid(cell, 'w:p');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const ps = lines.map((l) => setText(clone(first), l.trim(), gaps, { bold: false }));
  cell.c = [...cell.c.filter((x) => x.n === 'w:tcPr'), ...ps];
}

function fillFields(body, values, gaps) {
  const done = new Set();
  for (const row of all(body, 'w:tr')) {
    const cells = kids(row, 'w:tc');
    if (cells.length < 2) continue;
    const label = textOf(cells[0]);
    const key = LABELS.find(([, re]) => re.test(label))?.[0];
    if (!key || done.has(key)) continue;
    const target = cells.at(-1);
    done.add(key);
    if (key === 'pages') {
      const p = kid(target, 'w:p');
      const pPr = kid(p, 'w:pPr');
      const colon = cells.length === 2 && textOf(target).startsWith(':');
      target.c = [...target.c.filter((x) => x.n === 'w:tcPr'), W('p', '', [...(pPr ? [pPr] : []), ...(colon ? makeRuns(': ', RPR(22), gaps) : []), ...pageCount(RPR(22))])];
    } else if (key === 'disclaimer') {
      if (!textOf(target).replace(':', '')) fillCell(target, values.disclaimer, gaps);
    } else fillCell(target, (cells.length === 2 && textOf(target).startsWith(':') ? ': ' : '') + values[key], gaps);
  }
  return done;
}

// Publishing date and the person in charge, under their headings. The seal and
// the approval are left to those who sign.
function fillSignatures(body, values, gaps) {
  for (const tbl of all(body, 'w:tbl')) {
    const rows = kids(tbl, 'w:tr');
    const head = rows.findIndex((r) => /(Deney Sorumlusu|Person in charge)/i.test(textOf(r)));
    if (head < 0) continue;
    const cells = kids(rows.at(-1), 'w:tc');
    if (rows.length - 1 === head || cells.length < 3 || textOf(rows.at(-1))) return false;
    fillCell(cells[1], values.issued, gaps);
    fillCell(cells[2], values.responsible, gaps);
    return true;
  }
  return false;
}

function fillEquipment(body, instruments, lang, both, gaps) {
  for (const tbl of all(body, 'w:tbl')) {
    const rows = kids(tbl, 'w:tr');
    if (rows.length < 2 || !/(Ekipman Adı|Equipment Name)/i.test(textOf(rows[0]))) continue;
    const blank = rows.slice(1).find((r) => !textOf(r));
    if (!blank) return false;
    const make = (values) => {
      const row = clone(blank);
      // Long names need two lines.
      for (const h of all(row, 'w:trHeight')) h.a = h.a.replace(/ w:hRule="exact"/, '');
      const trPr = kid(row, 'w:trPr');
      if (trPr && !kid(trPr, 'w:cantSplit')) trPr.c.unshift(W('cantSplit'));
      kids(row, 'w:tc').forEach((c, i) => fillCell(c, values[i] ?? '-', gaps));
      return row;
    };
    const name = (i) => (both ? unique([i.name, i.nameEn]).join(' / ') : lang === 'en' && !i.nameEn ? `[${i.name}]` : instrumentName(i, lang));
    const made = instruments.length ? instruments.map((i) => make([name(i), i.brand || '-', i.serial || '-', i.cal ? dayText(i.cal) : WORDS[lang].na])) : [make([gapText('Cihaz seçilmedi', lang), '-', '-', '-'])];
    // One that fits on a page is not split between two.
    if (made.length <= 20) {
      const head = [];
      for (let i = body.c.indexOf(tbl) - 1; i >= 0 && body.c[i].n === 'w:p'; i--) {
        head.push(body.c[i]);
        if (textOf(body.c[i])) break;
      }
      for (const p of [...head, ...[rows[0], ...made.slice(0, -1)].flatMap((r) => all(r, 'w:p'))]) {
        let pPr = kid(p, 'w:pPr');
        if (!pPr) p.c.unshift((pPr = W('pPr')));
        if (!kid(pPr, 'w:keepNext')) pPr.c.splice(pPr.c[0]?.n === 'w:pStyle' ? 1 : 0, 0, W('keepNext'));
      }
    }
    const at = tbl.c.indexOf(rows[1]);
    tbl.c = tbl.c.filter((x) => !rows.slice(1).includes(x));
    tbl.c.splice(at, 0, ...made);
    return true;
  }
  return false;
}

// The order the schema wants inside w:rPr.
const RPR_ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'].map((n) => `w:${n}`);

// The report's number and "month-year" stand in the innermost table of the
// page headers, under the accreditation number.
function fillHeader(root, info, lang, gaps) {
  const inner = all(root, 'w:tbl').find((t) => !all(t, 'w:tbl').length && kids(t, 'w:tr').length === 3);
  if (!inner) return false;
  const day = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(info.issued);
  const [, no, month] = kids(inner, 'w:tr').map((r) => kids(r, 'w:tc').at(-1));
  if (!no || !month) return false;
  fillCell(no, info.reportNo || gapText('Rapor no', lang), gaps);
  // The first page's cell is narrow: keep the number on one line.
  for (const x of all(no, 'w:rPr')) x.c = [...x.c.filter((y) => !['w:sz', 'w:szCs'].includes(y.n)), val('sz', 14), val('szCs', 14)].sort((p, q) => RPR_ORDER.indexOf(p.n) - RPR_ORDER.indexOf(q.n));
  fillCell(month, day ? `${day[2].padStart(2, '0')}-${day[3].slice(2)}` : gapText('AA-YY', lang), gaps);
  return true;
}

// "DRAFT" in Calibri behind the text of every page, as Word's own watermark:
// Tasarım › Filigran › Kaldır takes it off the finished report.
function addWatermark(root, n) {
  const hdr = all(root, 'w:hdr')[0];
  if (!hdr) return false;
  let p = kids(hdr, 'w:p').at(-1);
  if (!p) hdr.c.push((p = W('p')));
  p.c.push(
    W('r', '', [
      W('rPr', '', [W('noProof')]),
      `<w:pict xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word"><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype><v:shape id="PowerPlusWaterMarkObject${7300 + n}" o:spid="_x0000_s${7300 + n}" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:460pt;height:172pt;rotation:315;z-index:-251650048;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="DRAFT"/><w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict>`,
    ]),
  );
  return true;
}

// ---------------------------------------------------------------- the report

// files: per test id, as scanProject lists them. Returns { bytes, gaps, warnings }.
export async function buildReport({ template, project, instruments, files, pathOf, loadPicture, disclaimer = {} }) {
  const lang = reportLang(project.report);
  const words = WORDS[lang];
  const zip = readZip(template);
  const read = (name) => {
    if (!zip.has(name)) throw new Error('Şablon bir Word (.docx) dosyası değil');
    return zip.get(name).toString('utf8');
  };
  const doc = parseXml(read('word/document.xml'));
  const body = all(doc, 'w:body')[0];
  if (!body) throw new Error('Şablonda içerik bulunamadı');
  const gaps = [];
  const warnings = [];

  // The headings between which tests, photos and results go.
  const heading = (re) => {
    const i = body.c.findIndex((x) => x.n === 'w:p' && re.test(textOf(x)));
    if (i < 0) throw new Error('Şablonda beklenen başlıklar yok (TESTLER, FOTOĞRAFLAR, SONUÇ). Doğru şablonun yüklü olduğunu kontrol et.');
    return body.c[i];
  };
  const hTests = heading(/^(TESTLER|TESTS)\b/);
  const hPhotos = heading(/^(FOTOĞRAFLAR|PHOTOS)\b/);
  const hResult = heading(/^(SONUÇ|RESULT)(?![a-zçğıöşü])/i);
  // The attachments are left out; the report ends with its results.
  const attach = body.c.findIndex((x) => x.n === 'w:p' && /^(EKLER|ATTACHMENTS)\b/.test(textOf(x)));
  const end = body.c.at(-1)?.n === 'w:sectPr' ? body.c.at(-1) : null;
  if (attach > body.c.indexOf(hResult)) body.c = body.c.filter((x, i) => i < attach || x === end);
  // One of the templates is in both languages.
  const both = /FOTOĞRAFLAR.*PHOTOS/.test(textOf(hPhotos));

  // Empty numbered lines left in a template would push the chapter numbers on.
  // Number 0 is "none"; without it the paragraph's style would number it.
  for (const x of body.c) {
    const pPr = x.n === 'w:p' && !textOf(x) && !all(x, 'w:drawing').length && kid(x, 'w:pPr');
    const num = pPr && kid(pPr, 'w:numPr');
    if (num) num.c = [val('ilvl', 0), val('numId', 0)];
  }

  const values = fieldValues(project, lang);
  // Some templates leave this blank; the usual wording is kept with the test texts.
  values.disclaimer = (lang === 'en' ? disclaimer.en : disclaimer.tr) || gapText('Feragat beyanı', lang);
  const done = fillFields(body, values, gaps);
  if (done.size < 15) warnings.push('Şablondaki bazı alanlar tanınmadı; ilk sayfaları kontrol et.');
  if (!fillSignatures(body, values, gaps)) warnings.push('İmza tablosu tanınmadı; yayım tarihi ve deney sorumlusu yazılamadı.');
  if (!fillEquipment(body, instruments, lang, both, gaps)) warnings.push('Ekipman tablosu tanınmadı; cihazlar yazılamadı.');

  const empty = REPORT_FIELDS.filter((f) => !f.must && !project.info[f.key]).map((f) => f.label);
  if (empty.length) warnings.push(`Boş olduğu için “-” yazıldı: ${empty.join(', ')}.`);
  // Valid on the days of the test is what counts, not today.
  const testDay = [...String(project.info.tested ?? '').matchAll(/\d{1,2}[./-]\d{1,2}[./-]\d{4}/g)].map((m) => parseDay(m[0])).filter(Boolean).sort().at(-1);
  if (testDay) for (const i of instruments) if (calState(i, testDay) === 'over') warnings.push(`Kalibrasyonu testten önce bitmiş: ${instrumentName(i)} ${i.serial} (${dayText(i.cal)}; son test günü ${dayText(testDay)}).`);
  // The usual texts speak of the electrodynamic shaker.
  const servo = instruments.some((i) => /servo/i.test(i.name));
  const dynamic = instruments.some((i) => /elektrodinamik/i.test(i.name));
  const shaker = (text) => {
    if (!servo || !/elektrodinamik sarsıcı|electrodynamic shaker/i.test(text)) return text;
    if (dynamic) {
      warnings.push('İki tür sarsıcı seçili; prosedürde “elektrodinamik” yazıyor. Her testte hangisinin kullanıldığını kontrol et.');
      return text;
    }
    warnings.push('Prosedürdeki “elektrodinamik sarsıcı”, seçilen cihaza göre “servohidrolik” yazıldı.');
    return text.replace(/(E|e)lektrodinamik(?= sarsıcı)/gi, (_, e) => (e === 'E' ? 'Servohidrolik' : 'servohidrolik')).replace(/(E|e)lectrodynamic(?= shaker)/gi, (_, e) => (e === 'E' ? 'Servohydraulic' : 'servohydraulic'));
  };

  // ---- pictures
  const rels = read('word/_rels/document.xml.rels');
  const newRels = [];
  const used = new Set();
  let nextId = 9000;
  const cache = new Map();
  async function pictures(test, group) {
    const out = [];
    for (const f of ordered(files[test.id]?.[group] ?? [], test.order[group])) {
      const file = pathOf(test, group, f.name);
      const pic = await loadPicture(file).catch(() => null);
      if (!pic) {
        warnings.push(`Rapora konmadı (resim değil): ${test.name} › ${f.name}`);
        continue;
      }
      let rel = cache.get(file);
      if (!rel) {
        rel = `rIdXloer${cache.size + 1}`;
        const name = `media/xloer${cache.size + 1}.${pic.ext}`;
        zip.set(`word/${name}`, pic.data);
        newRels.push(`<Relationship Id="${rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${name}"/>`);
        used.add(pic.ext);
        cache.set(file, rel);
      }
      out.push({ rel, pic, detail: test.captions[group]?.[f.name] ?? '' });
    }
    return out;
  }
  // number: "4.1.2.1" for a figure, "5.1" for a photo.
  const shown = new Set();
  const framed = (p, word, number, test, group) => (maxW, maxH) => {
    shown.add(p.rel);
    const lines = both
      ? [`${upper(WORDS.tr[word], 'tr')} ${number}. ${captionOf(test, group, p.detail, 'tr')}`, `${upper(WORDS.en[word], 'en')} ${number}. ${captionOf(test, group, p.detail, 'en')}`]
      : [`${words[word]} ${number}. ${captionOf(test, group, p.detail, lang)}`];
    return [
      W('p', '', [W('pPr', '', [W('spacing', ' w:before="160" w:after="120"'), val('jc', 'center')]), picture(nextId++, p.rel, p.pic, maxW, maxH)]),
      ...lines.map((l, i) => para(l, gaps, { center: true, size: 18, bold: true, italic: word === 'figure', before: 0, after: i === lines.length - 1 ? 140 : 40 })),
    ];
  };

  // ---- 4. tests, in the template's own headings
  const from = body.c.indexOf(hTests) + 1;
  const samples = body.c.slice(from, body.c.indexOf(hPhotos));
  // The templates hold two sample tests; the first may be numbered in its own
  // way, so it serves the first test and the second all others.
  const sample = (re, nth) => {
    const found = samples.filter((x) => x.n === 'w:p' && re.test(textOf(x)));
    if (!found.length) throw new Error('Şablonun TESTLER bölümü tanınmadı.');
    const copy = clone(found[Math.min(nth, found.length - 1)]);
    for (const r of all(copy, 'w:r')) r.c = r.c.filter((x) => !isBreak(x) && x.n !== 'w:lastRenderedPageBreak');
    // Never alone at the foot of a page.
    let pPr = kid(copy, 'w:pPr');
    if (!pPr) copy.c.unshift((pPr = W('pPr')));
    if (!kid(pPr, 'w:keepNext')) pPr.c.splice(pPr.c[0]?.n === 'w:pStyle' ? 1 : 0, 0, W('keepNext'));
    return copy;
  };
  const headings = [0, 1].map((nth) => [/^[.…]{2,}.*TEST/, /^TEST (PROSEDÜRÜ|PROCEDURE)/, /^TEST (DÜZENEĞİ|SETUP)/, /^TEST (VERİSİ|DATA)/].map((re) => sample(re, nth)));
  // The second sample is indented otherwise than the first: all as the first.
  const indOf = (p) => kid(kid(p, 'w:pPr'), 'w:ind');
  const indents = [indOf(headings[0][0]), headings[0].slice(1).map(indOf).find(Boolean)];
  for (const set of headings) {
    set.forEach((p, i) => {
      const ind = indents[Math.min(i, 1)];
      const pPr = kid(p, 'w:pPr');
      if (!ind || kid(pPr, 'w:ind')) return;
      const at = pPr.c.findIndex((x) => ['w:contextualSpacing', 'w:mirrorIndents', 'w:jc', 'w:textAlignment', 'w:outlineLvl', 'w:rPr', 'w:sectPr'].includes(x.n));
      pPr.c.splice(at < 0 ? pPr.c.length : at, 0, clone(ind));
    });
  }
  // "4.1.3.1 X-Ekseni Titreşim Test Verisi", numbered on by the template's own list.
  const list = headings.flat().map((p) => kid(kid(p, 'w:pPr'), 'w:numPr')).find((x) => x && kid(x, 'w:numId'));
  const axisHead = (axis, test) => {
    const said = (l) => captionOf(test, 'veri', `${axis}-Ekseni`, l);
    const p = para(both ? `${said('tr')} / ${said('en')}` : said(lang), gaps, { bold: true, keep: true, before: 120, after: 80 });
    const pPr = kid(p, 'w:pPr');
    if (list) pPr.c.splice(1, 0, W('numPr', '', [val('ilvl', 3), clone(kid(list, 'w:numId'))]));
    pPr.c.push(W('ind', ' w:left="1985" w:hanging="1100"'), val('outlineLvl', 3), RPR(22, true));
    return p;
  };
  // Tables of a test's charts, axis by axis; as one when no axis is named.
  // make(pics, under): under is the axis heading's own number, "2.", or ''.
  const byAxis = (pics, test, make) => {
    const axes = unique(pics.map((p) => axisOf(p.detail)));
    if (!axes.length) return [make(pics, ''), spacer()];
    let nth = 0;
    return [null, ...axes].flatMap((axis) => {
      const part = pics.filter((p) => axisOf(p.detail) === axis);
      if (!part.length) return [];
      return [...(axis ? [axisHead(axis, test)] : []), make(part, axis ? `${++nth}.` : ''), spacer()];
    });
  };
  const pageBreak = () => W('p', '', [W('r', '', [W('br', ' w:type="page"')])]);
  // Two charts to a page: the English and two-language pages have less room.
  const chartHeight = both ? 4300 : lang === 'en' ? 4500 : 4700;
  const testBody = [];
  const photoItems = [];
  const noPhotos = [];
  let photoNo = 0;
  for (const [n, test] of project.tests.entries()) {
    const no = `4.${n + 1}`;
    const [sTitle, ...heads] = headings[Math.min(n, 1)];
    if (n) testBody.push(pageBreak());
    const en = test.nameEn ? upper(test.nameEn, 'en') : `[${test.name}]`;
    testBody.push(setText(clone(sTitle), both ? `${upper(test.name, 'tr')} / ${en}` : lang === 'en' ? en : upper(test.name, 'tr'), gaps));
    const fill = (t) => fillValues(t, test, lang).replace(/\{standart\}/g, standardOf(test, lang)).replace(/\{süre\}/g, durationOf(test, lang) || gapText('Test süresi', lang)).replace(/\{no\}/g, no);
    const procedure = shaker(fill(lang === 'en' ? test.procedureEn : test.procedure));
    testBody.push(clone(heads[0]), ...(procedure ? paragraphs(procedure, gaps) : [para(gapText('Test prosedürü yazılmadı', lang), gaps)]));
    const profile = await pictures(test, 'profil');
    if (profile.length) testBody.push(pictureTable(profile.map((p, i) => framed(p, 'figure', `${no}.1.${i + 1}`, test, 'profil')), 1, 4600), spacer());
    const setup = await pictures(test, 'duzenek');
    testBody.push(clone(heads[1]), ...(setup.length ? [pictureTable(setup.map((p, i) => framed(p, 'figure', `${no}.2.${i + 1}`, test, 'duzenek')), 1, 5000), spacer()] : [para(gapText('Test düzeneği fotoğrafı eklenmedi', lang), gaps)]));
    const charts = await pictures(test, 'veri');
    // Put in order by hand, they stay so.
    const data = test.order.veri?.length ? charts : chartOrder(charts);
    if (alike(charts)) warnings.push(`${test.name} › Test verisi: aynı açıklamalı grafikler var, sıraları değiştirilmedi. Adımı ve yönü açıklamaya yaz (ör. “X-Ekseni 8.3 (Kontrol İvmeölçeri)”).`);
    const lacking = chartGaps(data);
    if (lacking.length) warnings.push(`${test.name} › Test verisi: ${lacking.join(', ')}.`);
    testBody.push(clone(heads[2]), ...(data.length ? byAxis(data, test, (part, under) => pictureTable(part.map((p, i) => framed(p, 'figure', `${no}.3.${under}${i + 1}`, test, 'veri')), 1, chartHeight)) : [para(gapText('Test verisi grafiği eklenmedi', lang), gaps), W('p')]));
    // 5. photos, test by test: before and after of each axis together.
    const shots = { once: await pictures(test, 'once'), sonra: await pictures(test, 'sonra') };
    const add = (p, group) => photoItems.push({ test: test.id, group, detail: p.detail, rel: p.rel, make: (w, h) => framed(p, 'photo', `5.${++photoNo}`, test, group)(w, h) });
    for (const detail of new Set([...shots.once, ...shots.sonra].map((p) => p.detail))) {
      for (const group of ['once', 'sonra']) for (const p of shots[group]) if (p.detail === detail) add(p, group);
    }
    for (const group of ['once', 'sonra']) if (!shots[group].length) noPhotos.push(para(`[${captionOf(test, group, '', lang).replace(/[[\]]/g, '')}: ${lang === 'en' ? 'photo not added' : 'fotoğraf eklenmedi'}]`, gaps));
  }
  // A picture reused in Word: tables are made in reading order, so photos last.
  const chosen = pickPhotos(photoItems);
  if (chosen.length < photoItems.length) warnings.push(`Fotoğraflar bölümüne ${photoItems.length} fotoğraftan ${chosen.length} tanesi kondu (en fazla ${MAX_PHOTOS}).`);
  const photos = [...noPhotos, ...(chosen.length ? [pictureTable(chosen.map((x) => x.make), 2, 4700), W('p')] : [])];
  // Those left out do not swell the file either, unless shown elsewhere.
  for (const { rel } of photoItems) {
    const i = shown.has(rel) ? -1 : newRels.findIndex((r) => r.includes(`Id="${rel}"`));
    if (i >= 0) zip.delete(`word/${/Target="([^"]+)"/.exec(newRels.splice(i, 1)[0])[1]}`);
  }
  if (!project.tests.length) testBody.push(para(gapText('Projeye test eklenmedi', lang), gaps));
  body.c.splice(from, samples.length, ...testBody);

  // Photos and results take the place of the template's samples. Their next
  // heading brings its own page break in some templates, a paragraph in others.
  const replaceBetween = (a, b, made) => {
    const start = body.c.indexOf(a) + 1;
    const count = (b ? body.c.indexOf(b) : body.c.length) - start;
    const broke = body.c.slice(start, start + count).some((x) => x.n === 'w:p' && all(x, 'w:br').some(isBreak));
    body.c.splice(start, count, ...made, ...(broke && b !== end ? [pageBreak()] : []));
  };
  if (samples.some((x) => x.n === 'w:p' && all(x, 'w:br').some(isBreak)) && !all(hPhotos, 'w:br').some(isBreak)) body.c.splice(body.c.indexOf(hPhotos), 0, pageBreak());
  replaceBetween(hPhotos, hResult, photos);

  // ---- 6. results: only what was written for each test
  const results = project.tests.flatMap((t) => {
    const title = lang === 'en' ? upper(t.nameEn || `[${t.name}]`, 'en') : upper(t.name, 'tr');
    const text = (lang === 'en' ? t.resultEn : t.result).replace(/\{standart\}/g, standardOf(t, lang));
    if (!text) warnings.push(`Sonuç yazılmadı: ${t.name}`);
    return [para(title, gaps, { bold: true, before: 160, keep: true }), ...(text ? paragraphs(text, gaps) : [para(gapText('Test sonucu yazılmadı', lang), gaps)])];
  });
  replaceBetween(hResult, end, results.length ? results : [para(gapText('Test sonucu yazılmadı', lang), gaps)]);

  tidyBreaks(body);

  // ---- write
  zip.set('word/document.xml', Buffer.from(writeXml(doc), 'utf8'));
  if (newRels.length) zip.set('word/_rels/document.xml.rels', Buffer.from(rels.replace('</Relationships>', `${newRels.join('')}</Relationships>`), 'utf8'));
  let types = read('[Content_Types].xml');
  for (const ext of used) if (!new RegExp(`Extension="${ext}"`, 'i').test(types)) types = types.replace(/<Default /, `<Default Extension="${ext}" ContentType="image/${ext}"/><Default `);
  // A template file (.dotx) becomes an ordinary document.
  types = types.replace('wordprocessingml.template.main+xml', 'wordprocessingml.document.main+xml');
  zip.set('[Content_Types].xml', Buffer.from(types, 'utf8'));
  let headers = 0;
  let marks = 0;
  for (const name of [...zip.keys()].filter((k) => /^word\/header\d+\.xml$/.test(k))) {
    const h = parseXml(read(name));
    // Shown on every page; count its gaps once.
    if (fillHeader(h, project.info, lang, headers ? [] : gaps)) headers++;
    if (addWatermark(h, marks)) marks++;
    zip.set(name, Buffer.from(writeXml(h), 'utf8'));
  }
  if (!marks) warnings.push('Şablonda üst bilgi yok; “DRAFT” yazısı konulamadı.');
  if (!headers) warnings.push('Üst bilgideki rapor numarası alanı tanınmadı.');
  return { bytes: writeZip(zip), gaps: unique(gaps), warnings: unique(warnings) };
}
