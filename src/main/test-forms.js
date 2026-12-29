// Fills in copies of the laboratory's Excel forms (shared/test-forms.js says
// what goes where). Only the cells written to change; the form's look, logo and
// print layout stay as they are.

import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { readWorkbook } from '../shared/xlsx.js';
import { FORMS_FOLDER } from '../shared/projects.js';
import { CHECKLISTS, DEVICES, FOLLOW_UP, formCells, formKind, isDevicePage, isFilled } from '../shared/test-forms.js';
import { RISK, riskCells, riskParts } from '../shared/risk-form.js';
import { readZip, writeZip } from './zip.js';
import { blocked, isBlocked, runFile } from './blocked.js';

const inflate = (data) => zlib.inflateRawSync(data);
const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const rowOf = (ref) => Number(/\d+$/.exec(ref)[0]);
const colOf = (ref) => [.../^[A-Z]+/.exec(ref)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

// The empty forms there: [{ id, label, name }]; the newest of each kind.
export async function listTestForms(root) {
  if (!root) return [];
  const dir = path.join(root, FORMS_FOLDER);
  const names = (await fsp.readdir(dir).catch(() => [])).filter((n) => /\.xlsx$/i.test(n) && !/^~\$/.test(n));
  const read = await Promise.all(
    names.map(async (name) => {
      try {
        const file = path.join(dir, name);
        const sheets = await readWorkbook(await fsp.readFile(file), inflate);
        return { name, at: (await fsp.stat(file)).mtimeMs, id: isFilled(sheets) ? null : formKind(sheets) };
      } catch {
        return { name, at: 0, id: null };
      }
    }),
  );
  read.sort((a, b) => b.at - a.at);
  return [FOLLOW_UP, DEVICES, ...CHECKLISTS, RISK].flatMap(({ id, label }) => {
    const hit = read.find((x) => x.id === id);
    return hit ? [{ id, label, name: hit.name }] : [];
  });
}

// Forms that came with this copy of the app, those the user has none of.
export async function seedTestForms(root, from) {
  const own = await listTestForms(root);
  const more = (await listTestForms(from)).filter((f) => !own.some((o) => o.id === f.id));
  if (more.length) await addTestForms(root, more.map((f) => path.join(from, FORMS_FOLDER, f.name)));
  const text = path.join(from, FORMS_FOLDER, PARAMS_FILE);
  await fsp.copyFile(text, path.join(root, FORMS_FOLDER, PARAMS_FILE), fsp.constants.COPYFILE_EXCL).catch(() => {});
}

// The usual text of the follow-up form's control parameters, beside the forms.
const PARAMS_FILE = 'KONTROL PARAMETRELERİ.txt';
export const readParams = (root) => (root ? fsp.readFile(path.join(root, FORMS_FOLDER, PARAMS_FILE), 'utf8').then((t) => t.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim(), () => '') : '');
export async function writeParams(root, text) {
  await fsp.mkdir(path.join(root, FORMS_FOLDER), { recursive: true });
  await fsp.writeFile(path.join(root, FORMS_FOLDER, PARAMS_FILE), text.trim().replace(/\r?\n/g, '\r\n'), 'utf8');
}

// Copies chosen files there; one that is no known form is refused by name.
export async function addTestForms(root, files) {
  const dir = path.join(root, FORMS_FOLDER);
  await fsp.mkdir(dir, { recursive: true });
  const added = [];
  const failed = [];
  for (const file of files) {
    const name = path.basename(file);
    try {
      const bytes = await fsp.readFile(file);
      const sheets = await readWorkbook(bytes, inflate);
      if (!formKind(sheets)) throw new Error('takip formu, risk analizi ya da kontrol listesi olarak tanınmadı');
      if (isFilled(sheets)) throw new Error('bir proje için doldurulmuş; boş hâlini yükle');
      // The same file again takes the old one's place, and is then the newest.
      await fsp.writeFile(path.join(dir, name), bytes);
      added.push(name);
    } catch (err) {
      failed.push({ name, error: err.message });
    }
  }
  return { added, failed };
}

function setCell(xml, ref, text) {
  const cell = (style) => `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
  const old = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
  if (old.test(xml)) return xml.replace(old, (_m, attrs) => cell(/\ss="\d+"/.exec(attrs)?.[0] ?? ''));
  // Not there while empty: put into its row, in column order.
  const row = new RegExp(`(<row [^>]*?\\br="${rowOf(ref)}"[^>]*?)(?:/>|>([\\s\\S]*?)</row>)`);
  if (!row.test(xml)) {
    // Nor its row: made before the first one below it.
    const next = [...xml.matchAll(/<row [^>]*?\br="(\d+)"/g)].find((m) => Number(m[1]) > rowOf(ref));
    const at = next?.index ?? xml.indexOf('</sheetData>');
    if (at < 0) throw new Error('Form dosyasının düzeni tanınmadı');
    return `${xml.slice(0, at)}<row r="${rowOf(ref)}">${cell('')}</row>${xml.slice(at)}`;
  }
  return xml.replace(row, (_m, head, body = '') => {
    const list = body.match(/<c [\s\S]*?(?:\/>|<\/c>)/g) ?? [];
    const at = list.findIndex((c) => colOf(/r="([A-Z]+\d+)"/.exec(c)[1]) > colOf(ref));
    list.splice(at < 0 ? list.length : at, 0, cell(''));
    return `${head}>${list.join('')}</row>`;
  });
}

// The worksheets' parts in workbook order, as readWorkbook gives them.
function sheetParts(zip) {
  const text = (name) => zip.get(name)?.toString('utf8') ?? '';
  const targets = new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(([m]) => [/\bId="([^"]+)"/.exec(m)?.[1], /\bTarget="([^"]+)"/.exec(m)?.[1]]));
  return [...text('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map(([m]) => {
    const t = targets.get(/\br:id="([^"]+)"/.exec(m)?.[1]) ?? '';
    return t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
  });
}

function mergesOf(xml) {
  return [...xml.matchAll(/<mergeCell ref="([A-Z]+\d+):([A-Z]+\d+)"/g)].map(([, a, b]) => [rowOf(a) - 1, colOf(a) - 1, rowOf(b) - 1, colOf(b) - 1]);
}

// The style as it is, but breaking long text into lines; its new number.
function wrapStyle(zip, made, style) {
  if (made.has(style)) return made.get(style);
  const name = 'xl/styles.xml';
  const xml = zip.get(name)?.toString('utf8') ?? '';
  const all = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  const list = all?.[1].match(/<xf\b[^>]*\/>|<xf\b[\s\S]*?<\/xf>/g) ?? [];
  if (!list[style]) return style;
  const head = /^<xf\b[^>]*?(?=\/?>)/.exec(list[style])[0].replace(/ applyAlignment="\d"/, '');
  const sides = /<alignment\b([^>]*?)\/>/.exec(list[style])?.[1].replace(/ (wrapText|vertical|shrinkToFit)="[^"]*"/g, '') ?? '';
  const guard = /<protection\b[^>]*\/>/.exec(list[style])?.[0] ?? '';
  list.push(`${head} applyAlignment="1"><alignment${sides} vertical="center" wrapText="1"/>${guard}</xf>`);
  zip.set(name, Buffer.from(xml.replace(all[0], () => `<cellXfs count="${list.length}">${list.join('')}</cellXfs>`), 'utf8'));
  made.set(style, list.length - 1);
  return list.length - 1;
}

// Lets a cell's text break into lines and its row grow to hold them.
function wrapCell(xml, { ref, text }, merges, styleFor) {
  const styled = xml.replace(new RegExp(`(<c r="${ref}")((?: s="(\\d+)")?)`), (_m, a, _s, n) => `${a} s="${styleFor(Number(n ?? 0))}"`);
  const width = (n) => Number([...xml.matchAll(/<col\b[^>]*>/g)].map(([m]) => ({ min: Number(/min="(\d+)"/.exec(m)[1]), max: Number(/max="(\d+)"/.exec(m)[1]), w: /width="([\d.]+)"/.exec(m)?.[1] })).find((c) => c.min <= n && n <= c.max)?.w ?? 9);
  const at = [rowOf(ref) - 1, colOf(ref) - 1];
  const box = merges.find((m) => m[0] === at[0] && m[1] === at[1]) ?? [...at, ...at];
  // A box over several rows has its room already.
  if (box[2] > box[0]) return styled;
  let chars = 0;
  for (let c = box[1]; c <= box[3]; c++) chars += width(c + 1);
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(8, chars * 0.95))), 0);
  return styled.replace(new RegExp(`<row [^>]*?\\br="${rowOf(ref)}"[^>]*?(?=/?>)`), (row) => {
    const now = Number(/ ht="([\d.]+)"/.exec(row)?.[1] ?? 15);
    const need = lines * 14.6 + 3;
    return need <= now ? row : `${row.replace(/ (ht|customHeight)="[^"]*"/g, '')} ht="${need.toFixed(1)}" customHeight="1"`;
  });
}

// Left out when the workbook is printed; still there in Excel.
function hideSheets(zip, hide) {
  if (!hide.length) return;
  const name = 'xl/workbook.xml';
  let n = -1;
  zip.set(name, Buffer.from(zip.get(name).toString('utf8').replace(/<sheet\b[^>]*>/g, (m) => (hide.includes(++n) ? m.replace(/ state="[^"]*"/, '').replace('<sheet', '<sheet state="hidden"') : m)), 'utf8'));
}

// What the risk analysis asks for, as riskParts tells it.
export async function readRiskForm(bytes) {
  const zip = readZip(bytes);
  const xml = sheetParts(zip).map((p) => zip.get(p).toString('utf8'));
  return riskParts((await readWorkbook(bytes, inflate)).map((s, i) => ({ ...s, merges: mergesOf(xml[i]) })));
}

// { bytes, left }: the form filled in; left: devices it had no room for.
// facts.risk: the answers of a risk analysis. facts.paper: to be printed, so
// without the device page, which is kept as a file of its own.
export async function fillTestForm(bytes, facts) {
  const zip = readZip(bytes);
  const parts = sheetParts(zip);
  const xml = parts.map((p) => zip.get(p).toString('utf8'));
  const sheets = (await readWorkbook(bytes, inflate)).map((s, i) => ({ ...s, merges: mergesOf(xml[i]) }));
  const hide = facts.paper && sheets.length > 1 ? sheets.flatMap((s, i) => (isDevicePage(s) ? [i] : [])) : [];
  const { cells, left = 0, hide: more = [] } = facts.risk ? riskCells(sheets, facts.risk) : formCells(sheets, facts.paper ? { ...facts, instruments: [] } : facts);
  const made = new Map();
  for (const c of cells) {
    xml[c.sheet] = setCell(xml[c.sheet], c.ref, c.text);
    if (c.wrap) xml[c.sheet] = wrapCell(xml[c.sheet], c, sheets[c.sheet].merges, (style) => wrapStyle(zip, made, style));
  }
  hideSheets(zip, [...hide, ...more]);
  parts.forEach((p, i) => zip.set(p, Buffer.from(xml[i], 'utf8')));
  return { bytes: writeZip(zip), left };
}

// The workbook with this sheet alone, and nothing left that spoke of the others.
function onlySheet(zip, keep) {
  const text = (name) => zip.get(name)?.toString('utf8') ?? '';
  const put = (name, xml) => zip.set(name, Buffer.from(xml, 'utf8'));
  const relsOf = (part) => part.replace(/([^/]+)$/, '_rels/$1.rels');
  const targets = (part) => [...text(relsOf(part)).matchAll(/\bTarget="([^"]+)"/g)].map(([, t]) => path.posix.normalize(t.startsWith('/') ? t.slice(1) : path.posix.join(path.posix.dirname(part), t)));
  const parts = sheetParts(zip);
  const stay = new Set(targets(parts[keep]));
  const drop = (part) => {
    const more = targets(part).filter((t) => !stay.has(t) && !/\/media\//.test(t));
    zip.delete(part);
    zip.delete(relsOf(part));
    more.forEach(drop);
  };
  parts.forEach((p, i) => i !== keep && drop(p));
  zip.delete('xl/calcChain.xml');
  let n = -1;
  const gone = [];
  const book = text('xl/workbook.xml')
    .replace(/<sheet\b[^>]*?(?:\/>|>\s*<\/sheet>)/g, (m) => {
      if (++n === keep) return m.replace(/ state="[^"]*"/, '');
      gone.push(/\br:id="([^"]+)"/.exec(m)[1]);
      return '';
    })
    .replace(/<definedName\b[^>]*\blocalSheetId="(\d+)"[^>]*>[\s\S]*?<\/definedName>/g, (m, at) => (Number(at) === keep ? m.replace(/localSheetId="\d+"/, 'localSheetId="0"') : ''))
    .replace(/<definedNames>\s*<\/definedNames>/, '')
    .replace(/ (activeTab|firstSheet)="\d+"/g, '');
  put('xl/workbook.xml', book);
  put('xl/_rels/workbook.xml.rels', text('xl/_rels/workbook.xml.rels').replace(/<Relationship\b[^>]*>/g, (m) => (gone.includes(/\bId="([^"]+)"/.exec(m)?.[1]) || /calcChain/.test(m) ? '' : m)));
  const types = '[Content_Types].xml';
  if (zip.has(types)) put(types, text(types).replace(/<Override\b[^>]*?PartName="\/([^"]+)"[^>]*>/g, (m, part) => (zip.has(part) ? m : '')));
  // Opened at its top.
  put(parts[keep], text(parts[keep]).replace(/<sheetView\b[^>]*>/, (m) => m.replace(/ (topLeftCell|tabSelected)="[^"]*"/g, '').replace('<sheetView', '<sheetView tabSelected="1"')));
}

// The empty device list: the page of its own, unless it lacks the notes under
// the table and the follow-up form's last page has them; that page then.
export async function deviceForm(own, follow) {
  const notes = (s) => s.rows.some((r) => r?.some((v) => /^\s*NOTLAR\b/i.test(String(v ?? ''))));
  if (own && (await readWorkbook(own, inflate)).some(notes)) return own;
  const sheets = follow ? await readWorkbook(follow, inflate) : [];
  const at = sheets.findIndex((s) => isDevicePage(s) && (!own || notes(s)));
  if (at < 0) return own;
  if (sheets.length === 1) return follow;
  const zip = readZip(follow);
  onlySheet(zip, at);
  return writeZip(zip);
}

const SCRIPT = `
$ErrorActionPreference = 'Stop'
try { $x = New-Object -ComObject Excel.Application } catch { [Console]::Error.Write('NOEXCEL'); exit 1 }
try {
  $x.Visible = $false
  $x.DisplayAlerts = $false
  $x.AutomationSecurity = 3
  $all = $null
  foreach ($f in (Get-ChildItem -LiteralPath $env:XLOER_FORMS -Filter *.xlsx | Sort-Object Name)) {
    $b = $x.Workbooks.Open($f.FullName, 0, $true)
    if ($null -eq $all) { $all = $b; continue }
    foreach ($s in $b.Worksheets) { $s.Copy([Type]::Missing, $all.Worksheets.Item($all.Worksheets.Count)) }
    $b.Close($false)
  }
  $all.ExportAsFixedFormat(0, $env:XLOER_PDF)
  $all.Close($false)
} finally { $x.Quit() }
`;

// Several workbooks into one PDF, in the given order, to print in one go.
export async function formsToPdf(files, target) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xloer-form-'));
  try {
    const pdf = path.join(dir, 'formlar.pdf');
    await Promise.all(files.map((f, i) => fsp.copyFile(f, path.join(dir, `${String(i).padStart(3, '0')}.xlsx`))));
    await new Promise((resolve, reject) => {
      runFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
        { windowsHide: true, timeout: 180000, env: { ...process.env, XLOER_FORMS: dir, XLOER_PDF: pdf } },
        (err, _out, stderr) => (err ? reject(isBlocked(err) ? blocked('Excel') : new Error(stderr.includes('NOEXCEL') ? 'Tek PDF için bu bilgisayarda Excel kurulu olmalı.' : 'Excel formları PDF’e çeviremedi.')) : resolve()),
      );
    });
    await fsp.copyFile(pdf, target).catch((err) => {
      throw new Error(['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? 'PDF şu an açık; kapatıp tekrar dene.' : err.message);
    });
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
