// "Cihazlar": the laboratory's measuring and test equipment, with its
// calibration dates. A project picks from them for its report's equipment table.
// (state.devices are the test systems named on invoices, something else.)

import { fold } from './search.js';

// Turkish and English names of common equipment, so a device written in one
// language can be put into a report in the other. Both stay editable.
const NAMES = [
  ['Servohidrolik Sarsıcı', 'Servohydraulic Shaker'],
  ['Elektrodinamik Sarsıcı', 'Electrodynamic Shaker'],
  ['İvmeölçer', 'Accelerometer'],
  ['Veri Toplama Cihazı', 'Datalogger'],
  ['Veri Toplama Cihazı', 'Data Logger'],
  ['Sıcaklık ve Nem Ölçer', 'Temperature and Humidity Meter'],
  ['Sıcaklık ve Nem Ölçer', 'Temperature and Humidity Data Logger'],
  ['Kontrolcü', 'Controller'],
  ['İklimlendirme Kabini', 'Climatic Chamber'],
  ['Termal Şok Kabini', 'Thermal Shock Chamber'],
  ['Toz Kabini', 'Dust Chamber'],
  ['Korozyon Kabini', 'Corrosion Chamber'],
  ['İletkenlik ve pH Ölçer', 'Conductivity and pH Meter'],
  ['Hidrometre', 'Hydrometer'],
  ['Mezür', 'Graduated Cylinder'],
  ['Hassas Terazi', 'Precision Balance'],
  ['Şeritmetre', 'Tape Measure'],
  ['Kumpas', 'Caliper'],
  ['Termokupl', 'Thermocouple'],
  ['Sarsıcı', 'Shaker'],
];

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// { name, nameEn } from a name in either language; the one not known is ''.
// A number at the end ("Mezür-2") is kept.
export function bothNames(raw) {
  const [, base, no] = /^(.*?)(\s*-\s*\d+)?$/.exec(clean(raw));
  const key = fold(base);
  const pair = NAMES.find(([tr, en]) => fold(tr) === key || fold(en) === key);
  if (pair) return { name: pair[0] + (no ?? ''), nameEn: pair[1] + (no ?? '') };
  return /[çğıöşü]/i.test(base) ? { name: clean(raw), nameEn: '' } : { name: '', nameEn: clean(raw) };
}

export const instrumentName = (i, lang = 'tr') => (lang === 'en' ? i.nameEn || i.name : i.name || i.nameEn);

// The groups devices are listed under. A device goes by its name unless one is
// chosen for it (i.category), which may also be a group of the user's own.
export const OTHER_CATEGORY = 'Diğerleri';
const CATEGORIES = [
  ['Sarsıcılar', 'sarsıcı'],
  ['Kontrolcüler', 'kontrolcü'],
  ['İvmeölçerler', 'ivmeölçer'],
  ['İklimlendirme Kabinleri', 'iklimlendirme'],
  ['Diğer Test Kabinleri', 'kabin'],
  ['Veri Toplama Cihazları', 'veri toplama'],
  ['Sıcaklık ve Nem Ölçerler', 'nem ölçer'],
];
export function guessCategory(i) {
  const name = fold(i.name || bothNames(i.nameEn).name);
  return CATEGORIES.find(([, word]) => name.includes(fold(word)))?.[0] ?? OTHER_CATEGORY;
}
export const categoryOf = (i) => i.category || guessCategory(i);

// Every group there is: the usual ones, the user's own, and the rest last.
export function allCategories(list) {
  const usual = CATEGORIES.map(([c]) => c);
  const own = [...new Set(list.map(categoryOf))].filter((c) => !usual.includes(c) && c !== OTHER_CATEGORY).sort((a, b) => a.localeCompare(b, 'tr'));
  return [...usual, ...own, OTHER_CATEGORY];
}

// [[category, its devices]] of those that have any, in that order.
export const byCategory = (list) => allCategories(list).map((c) => [c, list.filter((i) => categoryOf(i) === c)]).filter(([, l]) => l.length);

const pad = (n) => String(n).padStart(2, '0');

// 'YYYY-MM-DD' of an Excel day number, "05.01.2027" or "2027-01-05"; else null.
export function parseDay(value) {
  if (typeof value === 'number' && value > 20000 && value < 80000) return new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = clean(value);
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  const iso = m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

export const dayText = (iso) => (iso ? iso.split('-').reverse().join('.') : '');

// 'none' (needs no calibration), 'over', 'soon' (within 30 days) or 'ok'.
export function calState(i, today) {
  if (!i.cal) return 'none';
  if (i.cal < today) return 'over';
  return (Date.parse(i.cal) - Date.parse(today)) / 86400000 <= 30 ? 'soon' : 'ok';
}

const NAME_HEAD = new Set(['equipment name', 'ekipman adi', 'cihaz adi'].map(fold));

// Every "Equipment Name | Brand/Model | Type/Serial Number | Calibration
// Validity Date" table of a workbook (readWorkbook in xlsx.js), wherever it
// stands on the sheet; several may be side by side.
export function parseInstrumentWorkbook(sheets) {
  const out = [];
  for (const { rows } of sheets) {
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < (rows[r]?.length ?? 0); c++) {
        if (!NAME_HEAD.has(fold(clean(rows[r][c])).replace(/ı/g, 'i'))) continue;
        for (let y = r + 1; y < rows.length; y++) {
          const [name, brand, serial, cal, note] = [0, 1, 2, 3, 4].map((n) => rows[y]?.[c + n]);
          // Lists have gaps; the table ends where another one starts.
          if (!clean(name) || ![brand, serial, cal].some((v) => clean(v))) continue;
          if (NAME_HEAD.has(fold(clean(name)).replace(/ı/g, 'i'))) break;
          // The next column holds a remark, unless another table starts there.
          const remark = typeof note === 'string' && !clean(rows[r][c + 4]) && !NAME_HEAD.has(fold(clean(note))) ? clean(note) : '';
          out.push({ ...bothNames(name), brand: dash(brand), serial: dash(serial), cal: parseDay(cal), note: remark });
        }
      }
    }
  }
  return out;
}

// "-" in a list means there is none.
const dash = (v) => (/^[-–]?$/.test(clean(v)) ? '' : clean(v));

// The same piece of equipment: by serial number, else by name and brand.
export function sameInstrument(a, b) {
  if (a.serial || b.serial) return fold(a.serial) === fold(b.serial);
  return fold(a.name || a.nameEn) === fold(b.name || b.nameEn) && fold(a.brand) === fold(b.brand);
}
