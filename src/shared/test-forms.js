// The laboratory's Excel forms for a test: the follow-up form, with the device
// list on its last page, and a checklist for each kind of machine. The empty
// ones are the user's own files; which is which is read from their titles, and
// where to write from their labels, so that a new revision still works.

import { fold } from './search.js';
import { dayText, instrumentName } from './instruments.js';
import { testKinds } from './project-stats.js';
import { fieldsOf } from './test-values.js';

// title: in the form's own title. kinds: the tests it is needed for (kinds of
// project-stats.js). device: a chosen device of that name asks for it too.
export const CHECKLISTS = [
  { id: 'servo', label: 'Servo hidrolik', title: /servo ?hidrolik/, kinds: [], device: /servo ?hidrolik/ },
  { id: 'sarsici', label: 'Sarsıcı', title: /sarsici|shaker/, kinds: ['Titreşim', 'Mekanik şok'], device: /sarsici|shaker/ },
  { id: 'termal-sok', label: 'Termal şok kabini', title: /termal sok/, kinds: ['Termal şok'], device: /termal sok/ },
  { id: 'iklim', label: 'İklimlendirme kabini', title: /iklimlendirme/, kinds: ['İklimlendirme'], device: /iklimlendirme/ },
  { id: 'korozyon', label: 'Korozyon kabini', title: /korozyon/, kinds: ['Tuz ve korozyon'], device: /korozyon/ },
  { id: 'solar', label: 'Solar kabini', title: /solar/, kinds: ['Güneş ışınımı'], device: /solar/ },
  { id: 'ivme', label: 'Statik ivme sistemi', title: /statik ivme/, kinds: ['İvmelenme'], device: /statik ivme/ },
];
export const FOLLOW_UP = { id: 'takip', label: 'Çalışma takip formu' };
export const DEVICES = { id: 'cihaz', label: 'Cihaz listesi' };

// What one is called once made for a project.
export const onceName = (form, test = '') => (form.id === 'risk' ? 'İŞ ÖNCESİ RİSK ANALİZİ' : form.id === FOLLOW_UP.id ? `ÇALIŞMA TAKİP FORMU${test ? ` - ${test}` : ''}` : `KONTROL LİSTESİ - ${form.label}`);

const clean = (v) => fold(v).replace(/\s+/g, ' ').trim();

// One filled in for a project already is no empty form.
export const isFilled = (sheets) => sheets.some((s) => s.rows.slice(0, 8).flat().some((v) => /\bp\d\d-\d/.test(clean(v))));

// The page with nothing but the device table.
export function isDevicePage({ rows }) {
  const labels = rows.flat().filter(Boolean).map(clean);
  return !labels.some((l) => /^test adi\b/.test(l)) && labels.some((l) => /^cihaz adi\b/.test(l));
}

// The settings typed for a test, one a line, under the usual control text.
export const paramsText = (usual, test) => [usual, ...(test ? fieldsOf(test).filter((f) => f.value).map((f) => `${f.label}: ${f.value}`) : [])].filter(Boolean).join('\n');

// 'takip', 'cihaz', 'risk', a checklist's id, or null, from the workbook's first rows.
export function formKind(sheets) {
  const head = clean(sheets.flatMap((s) => s.rows.slice(0, 4).flat()).filter(Boolean).join(' '));
  if (/risk analizi/.test(head)) return 'risk';
  // The device page of the follow-up form may be a file of its own.
  if (/takip formu/.test(head)) return isDevicePage({ rows: sheets.flatMap((s) => s.rows) }) ? DEVICES.id : FOLLOW_UP.id;
  return /kontrol listesi/.test(head) ? (CHECKLISTS.find((c) => c.title.test(head))?.id ?? null) : null;
}

// The checklists a project needs, by its tests and devices.
export function checklistsFor(tests, instruments) {
  const kinds = new Set(tests.flatMap((t) => testKinds([t.name])));
  const names = instruments.map((i) => clean(instrumentName(i)));
  const byDevice = CHECKLISTS.filter((c) => names.some((n) => c.device.test(n) && !(c.id === 'sarsici' && /servo ?hidrolik/.test(n))));
  const byTest = CHECKLISTS.filter((c) => c.kinds.some((k) => kinds.has(k)));
  // Shaken on the servo-hydraulic one only: not the other shaker's list.
  const servoOnly = byDevice.some((c) => c.id === 'servo') && !byDevice.some((c) => c.id === 'sarsici');
  return CHECKLISTS.filter((c) => byDevice.includes(c) || (byTest.includes(c) && !(c.id === 'sarsici' && servoOnly))).map((c) => c.id);
}

// The form asks for hours.
export function hoursOf(duration) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(saat|sa|dakika|dk|gun|hours?|h|minutes?|min|days?)\.?\s*$/.exec(fold(duration));
  if (!m) return duration;
  const n = Number(m[1].replace(',', '.'));
  const hours = /^(d(k|ak)|m)/.test(m[2]) ? n / 60 : /^(gun|day)/.test(m[2]) ? n * 24 : n;
  return String(Math.round(hours * 100) / 100).replace('.', ',');
}

const col = (n) => (n >= 26 ? col(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
export const cellName = (r, c) => col(c) + (r + 1);

// What to write where: { cells: [{ sheet, ref, text }], left: devices without
// room }. sheets: rows and merges ([[r1, c1, r2, c2]]) of the empty form.
export function formCells(sheets, { code, title, customer, engineer, test, params, instruments }) {
  const cells = [];
  let left = 0;
  sheets.forEach(({ rows, merges = [] }, sheet) => {
    const put = (r, c, text) => text && cells.push({ sheet, ref: cellName(r, c), text });
    // The cell after a label, past the label's merged ones.
    const after = (r, c) => (merges.find((m) => m[0] === r && m[1] === c)?.[3] ?? c) + 1;
    rows.forEach((row, r) =>
      row?.forEach((value, c) => {
        if (typeof value !== 'string') return;
        const label = clean(value);
        // "Proje No:" keeps its answer in the same cell.
        const inside = /:$/.test(label);
        const answer = (text) => text && (inside ? put(r, c, `${value.trim()} ${text}`) : put(r, after(r, c), text));
        // The follow-up form has room for the project's whole name.
        if (/^proje (no|kodu)\b/.test(label)) answer(inside ? code : title || code);
        else if (/^test muhendisi\b/.test(label) && label.length < 40) answer(engineer);
        else if (/^firma\b/.test(label)) answer(customer);
        else if (/^test adi\b/.test(label)) answer(test?.name);
        else if (/^test suresi\b/.test(label)) answer(test && hoursOf(test.duration));
        else if (/^test standardi\b/.test(label)) answer(test?.standard);
        else if (/^kontrol\/test parametreleri\b/.test(label)) {
          put(r + 1, c, params ?? paramsText('', test));
        } else if (/^cihaz adi\b/.test(label)) {
          // The table's other headings, and its empty rows down to the next text.
          const brand = row.findIndex((v) => /^marka/.test(clean(v)));
          const cal = row.findIndex((v) => /kalibrasyon tarihi/.test(clean(v)));
          if (brand < 0 || cal < 0) return;
          let end = r + 1;
          const last = Math.max(rows.length, ...merges.map((m) => m[2] + 1));
          while (end < last && !rows[end]?.some((v) => String(v ?? '').trim()) && merges.some((m) => m[0] === end && m[1] === brand)) end++;
          const room = end - r - 1;
          if (!room) return;
          instruments.slice(0, room).forEach((i, n) => {
            put(r + 1 + n, c, instrumentName(i));
            put(r + 1 + n, brand, [i.brand, i.serial].filter(Boolean).join(' / ') || '-');
            put(r + 1 + n, cal, dayText(i.cal) || '-');
          });
          left = Math.max(left, instruments.length - room);
        }
      }),
    );
  });
  return { cells, left };
}
