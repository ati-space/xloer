// What an offer says is to be done: its numbered services with their codes,
// each read as the tests it means. The names of the services are read, not
// their codes, so that a new price list changes nothing.

import { fold } from './search.js';

const CODE = /^(?=(?:.*\d){3})(?!TEST\d)[A-Z][A-Z\d]{6,16}$/;
// Services that are not a test.
const NOT_TEST = /fikstur|aparat|duzenek|duzenegi|rapor|kurulum|tasarim|imalat|veri toplama|danisman|kargo/;
// By the service's name; several names: one of them, to be chosen.
const KINDS = [
  [/termal sok|sicak ?- ?soguk sok|thermal shock/, ['Termal Şok Testi']],
  [/mekanik sok|mechanical shock/, ['Mekanik Şok Testi']],
  [/kombine/, ['Titreşim ve Sıcaklık Çevrimi Testi', 'Titreşim Testi']],
  [/titresim|vibration/, ['Titreşim Testi']],
  [/korozyon|tuz|salt/, ['Tuz Sisi Testi']],
  [/\btoz\b|dust/, ['Toz Testi']],
  [/yagmur|su girisi|rain/, ['Yağmur Testi']],
  [/dusme|\bdrop\b/, ['Serbest Düşme Testi']],
  [/ivme|acceleration/, ['İvmelenme Testi']],
  [/iklim|sicak|soguk|\bnem\b|climat|temperature/, ['Yüksek Sıcaklık Testi', 'Düşük Sıcaklık Testi', 'Nem Testi', 'Sıcaklık Çevrimi Testi']],
  [/hidrolik/, ['Yapısal Test']],
];
// Which of the climatic tests its note asks for, when it says so.
const CLIMATE = [
  ['Nem Testi', /\bnem\b|humidity|method 507|yontem 507|60068-2-(30|78)\b/],
  ['Sıcaklık Çevrimi Testi', /cevrim|cycl/],
  ['Yüksek Sıcaklık Testi', /yuksek sicaklik|high temp|(method|yontem) 501|60068-2-2\b/],
  ['Düşük Sıcaklık Testi', /dusuk sicaklik|low temp|(method|yontem) 502|60068-2-1\b/],
];

const STANDARDS = [
  /MIL[- ]STD[- ]\d{3}[A-Z]?(?: ?W?\/?_?-? ?(?:CHG|Change)[- ]?\d)?(?: (?:Method|Yöntem|Metot|Metod) [\d.]+\d)?(?: (?:Procedure|Prosedür) [IVX]+(?:-[A-Z])?)?/gi,
  /(?:RTCA )?DO-?160[A-Z]?(?:,? Sec(?:tion|\.)? ?\d+)?(?:,? Cat(?:egory|\.)? ?[A-Z]\d?)?/gi,
  /(?:(?:TS|DIN|BS|EN|IEC|ISO)[ /-]?)+ ?\d{4,5}(?:-\d+)*/g,
  /UN ?38\.3/gi,
  /ECE[- ]?R ?\d+/gi,
  /CETP ?:? ?[\dA-Z.]+(?:-[\dA-Z]+)*/g,
];

export function standardsIn(text) {
  const found = STANDARDS.flatMap((re) => [...text.matchAll(re)].map((m) => ({ at: m.index, name: m[0].trim() })));
  const names = [...new Set(found.sort((a, b) => a.at - b.at).map((x) => x.name))];
  // "MIL-STD-810H" says nothing beside "MIL-STD-810H Method 514.8".
  return names.filter((n) => !names.some((x) => x !== n && x.startsWith(`${n} `)));
}

// "… Procedure I, … Procedure II" of one method: "… Procedure I, II".
function joinStandards(names) {
  const out = [];
  for (const n of names) {
    const [, base, part] = /^(.* (?:Procedure|Prosedür) )(\S+)$/i.exec(n) ?? [];
    const same = base && out.find((x) => x.base === base);
    if (same) same.text += `, ${part}`;
    else out.push({ base, text: n });
  }
  return out.map((x) => x.text).join(', ');
}

// [{ code, title, note, standard, accredited, choices: [test names], tests: [{ name, kind, note }] }]
// kind: the usual test it is, '' where one of the choices must be picked.
export function readOffer(text) {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const items = [];
  for (const [i, code] of lines.entries()) {
    if (!CODE.test(code)) continue;
    // Its name: what stands above, up to the row's number or the last price.
    const head = [];
    for (let k = i - 1; k >= 0 && head.length < 3 && !/^\d{1,3}$|^[€$₺]|^(Tutar|Adet)$|Akreditasyon Kapsam/i.test(lines[k]) && !CODE.test(lines[k]); k--) head.unshift(lines[k]);
    // The price list's own ending of the code ("08S") is printed onto the name.
    const title = head.join(' ').replace(/(?<=[^\s\d])(\d{2})?[A-Z]$/, (end) => (code.endsWith(end) ? '' : end));
    if (!/\p{Ll}/u.test(title)) continue;
    const body = [];
    let accredited = null;
    for (const line of lines.slice(i + 1, i + 40)) {
      if (/^[€$₺]|^TOPLAM/.test(line) || CODE.test(line)) break;
      if (/Akreditasyon Kapsam/i.test(line)) {
        accredited = !/kapsamı? ?dışı/i.test(line);
        break;
      }
      body.push(line);
    }
    // The machine's limits at the end are not about this test.
    const limits = body.findIndex((l) => /^(Maksimum|Sıcak Kabin|Frekans Aralığı|-? ?\d+ ila)/i.test(l));
    const note = body.slice(0, limits < 0 ? undefined : limits);
    const name = fold(title);
    const choices = NOT_TEST.test(name) ? [] : (KINDS.find(([re]) => re.test(name))?.[1] ?? ['']);
    // An order letter's own codes, not a service.
    if (choices[0] === '' && accredited == null) continue;
    const all = fold(note.join(' '));
    const kind = choices.length === 1 ? choices[0] : (CLIMATE.find(([n, re]) => choices.includes(n) && re.test(all))?.[0] ?? '');
    // "Titreşim Testi - 1 (Kara Yolu)", "… - 2 (…)": each is a test.
    const own = [...note.join('\n').matchAll(/^(.*?Test(?:i)?) ?- ?\d+ ?\(([^)]+)\)/gm)].map((m) => ({ name: `${kind || m[1].trim()} (${m[2].trim()})`, kind }));
    const joined = note.join(' ').slice(0, 600);
    items.push({
      code,
      title,
      note: joined,
      standard: joinStandards(standardsIn(joined)).slice(0, 200),
      accredited,
      choices: choices.filter(Boolean),
      tests: !choices.length ? [] : own.length > 1 ? own : [{ name: kind, kind }],
    });
  }
  return items;
}
