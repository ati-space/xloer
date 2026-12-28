// Numbers behind the Projeler dashboard ("Pano"): projects per year and per
// customer, how many have a report, and which kinds of test they are about.

import { fold } from './search.js';
import { projectYear } from './projects.js';
import { customerKey } from './customers.js';

// Read from titles and test names, on folded text; a project can be of several.
const KINDS = [
  ['Titreşim', /titresim|vibration/],
  ['Mekanik şok', /mekanik (?:sok|darbe)|mechanical shock|(?<!termal |isil )\bsok test|fonksiyonel sok/],
  ['Termal şok', /(?:termal|isil) sok|sicaklik soku|thermal shock/],
  ['İklimlendirme', /iklim|sicaklik(?! soku)|\bnem\b|humidity|climatic|temperature/],
  ['İvmelenme', /ivme|acceleration|santrifuj/],
  ['IP, su ve toz', /\bipx?\d|\bip \d|yagmur|\btoz\b|sizdirmaz|\brain\b|\bdust\b/],
  ['Tuz ve korozyon', /\btuz|korozyon|salt|corrosion/],
  ['Güneş ışınımı', /solar|gunes|\buv\b/],
  ['Batarya (UN 38.3)', /\bun ?38|batarya|\bpil\b|battery/],
  ['Basınç ve irtifa', /basinc|irtifa|altitude|pressure|burst|patlatma/],
  ['Düşme', /dusme|\bdrop\b/],
  ['Çevresel (genel)', /cevresel|environmental/],
];
export const OTHER_KIND = 'Diğer';

export function testKinds(texts) {
  const t = fold(texts.filter(Boolean).join(' | ')).replace(/\s+/g, ' ');
  const found = KINDS.filter(([, re]) => re.test(t)).map(([name]) => name);
  return found.length ? found : [OTHER_KIND];
}

// items: [{ project, customer, reports, kinds }]
export function projectSummary(items) {
  return {
    projects: items.length,
    customers: new Set(items.map((x) => customerKey(x.customer)).filter(Boolean)).size,
    reported: items.filter((x) => x.reports > 0).length,
    active: items.filter((x) => x.project.status === 'active' || x.project.status === 'waiting').length,
  };
}

function groups(items, keysOf) {
  const out = new Map();
  for (const x of items) {
    for (const { key, name } of keysOf(x)) {
      if (!out.has(key)) out.set(key, { key, name, items: [] });
      out.get(key).items.push(x);
    }
  }
  return [...out.values()].map(({ key, name, items: own }) => ({ key, name, ...projectSummary(own) }));
}

// Every year from the first to the last, empty ones too.
export function byYear(items) {
  const found = new Map(groups(items, (x) => [{ key: projectYear(x.project), name: '' }]).map((g) => [g.key, g]));
  if (!found.size) return [];
  const [from, to] = [Math.min(...found.keys()), Math.max(...found.keys())];
  return Array.from({ length: to - from + 1 }, (_x, i) => ({ ...projectSummary([]), ...found.get(from + i), year: from + i }));
}

const biggest = (a, b) => b.projects - a.projects || a.name.localeCompare(b.name, 'tr');
export const byCustomer = (items) => groups(items, (x) => (x.customer ? [{ key: customerKey(x.customer), name: x.customer }] : [])).sort(biggest);
export const byKind = (items) => groups(items, (x) => x.kinds.map((k) => ({ key: k, name: k }))).sort((a, b) => (a.key === OTHER_KIND) - (b.key === OTHER_KIND) || biggest(a, b));
