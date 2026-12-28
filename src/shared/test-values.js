// The values set during a test ("30 g", "11 ms"). They are the [bracketed]
// parts of its procedure: what is typed for them goes into the report, the
// rest stays marked there.

import { fold } from './search.js';

// Named in both languages; unit: added to a bare number.
const FIELDS = [
  { tr: 'frekans bandı', en: 'frequency band', unit: 'Hz', picks: ['5-500 Hz', '7-200 Hz', '10-500 Hz', '10-2000 Hz'] },
  { tr: 'titreşim türü', en: 'vibration type', picks: ['rastgele', 'sinüs'] },
  { tr: 'ivme', en: 'acceleration', unit: 'g', picks: ['15 g', '20 g', '25 g', '30 g', '40 g', '50 g'] },
  { tr: 'darbe şekli', en: 'pulse shape', picks: ['Yarım sinüs', 'Testere dişi', 'Trapez'] },
  { tr: 'darbe süresi', en: 'pulse duration', unit: 'ms', picks: ['6 ms', '10 ms', '11 ms', '27 ms'] },
  { tr: 'eksen sayısı', en: 'number of axes', picks: ['3', '1'] },
  { tr: 'darbe sayısı', en: 'number of shocks', picks: ['3', '10'] },
  { tr: 'yön sayısı', en: 'number of directions', picks: ['6'] },
  { tr: 'düşük sıcaklık', en: 'low temperature', picks: ['-40', '-46', '-55'] },
  { tr: 'yüksek sıcaklık', en: 'high temperature', picks: ['+55', '+71', '+75', '+85'] },
  { tr: 'değişim hızı', en: 'change rate', picks: ['1', '2', '3', '5', '10', '15'] },
  { tr: 'bekleme süresi', en: 'dwell time', picks: ['30 dakika', '1 saat', '2 saat', '4 saat'] },
  { tr: 'geçiş süresi', en: 'transfer time', picks: ['10 saniye', '30 saniye', '1 dakika'] },
  { tr: 'çevrim sayısı', en: 'number of cycles', picks: ['3', '6', '10', '30', '100'] },
  { tr: 'bağıl nem', en: 'relative humidity', picks: ['50', '90', '95'] },
  { tr: 'püskürtme süresi', en: 'spray time', picks: ['24 saat', '48 saat'] },
  { tr: 'kurutma süresi', en: 'drying time', picks: ['24 saat', '48 saat'] },
  { tr: 'pH aralığı', en: 'pH range', picks: ['6,5-7,2'] },
  { tr: 'düşme yüksekliği', en: 'drop height', unit: 'cm', picks: ['100 cm', '122 cm'] },
  { tr: 'zemin', en: 'floor', picks: ['beton', 'çelik'] },
  { tr: 'yüzey sayısı', en: 'number of sides', picks: ['6'] },
];
const DURATIONS = ['10 dakika', '15 dakika', '30 dakika', '1 saat', '2 saat', '4 saat', '8 saat', '24 saat'];

const GAP = /\[([^\][]+)\]/g;
const gapsOf = (text) => [...new Map([...String(text ?? '').matchAll(GAP)].map((m) => [fold(m[1].trim()), m[1].trim()])).values()];
const known = (name) => FIELDS.find((f) => fold(f.tr) === fold(name) || fold(f.en) === fold(name));

// The key a gap is kept under: its Turkish name, folded. An unknown English
// gap is the Turkish one at the same place, when both texts have as many.
function keyer(test) {
  const tr = gapsOf(test.procedure);
  const en = gapsOf(test.procedureEn);
  const pairs = new Map(tr.length === en.length ? en.map((name, i) => [fold(name), tr[i]]) : []);
  return (name) => fold(known(name)?.tr ?? (tr.some((x) => fold(x) === fold(name)) ? name : pairs.get(fold(name))) ?? name);
}

// [{ key, label, unit, picks, value }] in the order of the text.
export function fieldsOf(test) {
  const key = keyer(test);
  const out = new Map();
  for (const name of [...gapsOf(test.procedure), ...gapsOf(test.procedureEn)]) {
    const k = key(name);
    if (out.has(k)) continue;
    const f = known(name);
    const label = f?.tr ?? name;
    out.set(k, { key: k, label: /^.\p{Lu}/u.test(label) ? label : label.charAt(0).toLocaleUpperCase('tr') + label.slice(1), unit: f?.unit ?? '', picks: f?.picks ?? [], value: test.values?.[k] ?? '' });
  }
  return [...out.values()];
}
export const durationPicks = DURATIONS;

const NUMBER = /^[-+±]?\d+([.,]\d+)?$/;
const WORDS = [
  [/\bsaat\b/gi, 'hours'],
  [/\b(dakika|dk)\b/gi, 'minutes'],
  [/\b(saniye|sn)\b/gi, 'seconds'],
  [/\bgün\b/gi, 'days'],
  [/\bhafta\b/gi, 'weeks'],
  [/\bçevrim\b/gi, 'cycles'],
  [/eksen başına/gi, 'per axis'],
  [/yarım sinüs/gi, 'half-sine'],
  [/testere dişi/gi, 'sawtooth'],
  [/trapez/gi, 'trapezoidal'],
  [/rastgele/gi, 'random'],
  [/sinüs/gi, 'sine'],
  [/beton/gi, 'concrete'],
  [/çelik/gi, 'steel'],
];
// "2 saat" -> "2 hours", for an English report.
export function valueEn(text) {
  const out = WORDS.reduce((t, [re, to]) => t.replace(re, to), String(text ?? ''));
  return out.replace(/(^|[^\d.,])1 (hour|minute|second|day|week|cycle)s\b/g, '$11 $2').replace(/(\d),(\d)/g, '$1.$2');
}

export const standardEn = (text) => String(text ?? '').replace(/\b(Yöntem|Metot|Metod)\b/gi, 'Method').replace(/\bProsedür(?!\p{L})/giu, 'Procedure');

// The text with the typed values in place of their gaps.
export function fillValues(text, test, lang = 'tr') {
  const key = keyer(test);
  return String(text ?? '').replace(GAP, (gap, name, at, all) => {
    const value = test.values?.[key(name.trim())];
    if (!value) return gap;
    const unit = known(name.trim())?.unit;
    const bare = unit && NUMBER.test(value) && !fold(all.slice(at + gap.length).trimStart()).startsWith(fold(unit));
    const full = bare ? `${value} ${unit}` : value;
    return lang === 'en' ? valueEn(full) : full;
  });
}

// Shocks in all: both ways on each axis; null until both are typed.
export function shockTotal(test) {
  const [axes, shocks] = ['eksen sayısı', 'darbe sayısı'].map((n) => Number(test.values?.[fold(n)]));
  return axes > 0 && shocks > 0 && /her yön/i.test(test.procedure) ? axes * 2 * shocks : null;
}
