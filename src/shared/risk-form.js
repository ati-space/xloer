// The laboratory's "İş Öncesi Risk Analizi" workbook: the analysis itself, a
// list of dangers, and work permits that are needed for some jobs only. What
// can be answered is read from the empty form's own labels, so that it is
// asked on the screen in its words and written where it belongs. An answer is
// kept under its question's text: one whose wording changes in a new revision
// is asked again rather than written to another question.

import { fold } from './search.js';
import { cellName } from './test-forms.js';

export const RISK = { id: 'risk', label: 'İş öncesi risk analizi' };

const clean = (v) => fold(v).replace(/\s+/g, ' ').trim();
const plain = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const bare = (v) => plain(v).replace(/\s*:$/, '');

// [{ title, permit, show, fields, heads, steps, groups, questions, notes }] by
// sheet. A field or question: { key, label, ... } and where it is written.
export function riskParts(sheets) {
  return sheets.map(({ rows, merges = [] }, sheet) => {
    const seen = new Map();
    const keyOf = (label) => {
      const base = `${sheet}/${clean(label).replace(/ ?:$/, '')}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return n > 1 ? `${base}#${n}` : base;
    };
    const at = (r, c) => plain(rows[r]?.[c]);
    const title = plain(rows.slice(0, 4).flat().find((v) => plain(v)) ?? '');
    const part = { sheet, title, permit: /izin formu/.test(clean(title)), fields: [], heads: [], steps: [], groups: [], questions: [] };
    // Answered in the label's own cell, or in the box beside it.
    const inside = (r, c, label, more = {}) => part.fields.push({ key: keyOf(label), label: bare(label), r, c, inside: true, ...more });
    const beside = (r, c, label, more = {}) => {
      const box = merges.filter((m) => m[0] === r && m[1] > c).sort((a, b) => a[1] - b[1])[0];
      part.fields.push({ key: keyOf(label), label: bare(label), r, c: box?.[1] ?? c + 1, ...more });
    };
    const dated = (label) => (/tarih/.test(clean(label)) && !/saat/.test(clean(label)) ? { date: true } : {});

    if (part.permit) {
      const top = rows.findIndex((row) => row?.some((v) => /alinmasi gereken/.test(clean(v))));
      rows.forEach((row, r) =>
        row?.forEach((v, c) => {
          const label = clean(v);
          if (!label || r < 5) return;
          if (r < top) beside(r, c, v, dated(v));
          else if (/^notlar\b/.test(label)) part.fields.push({ key: keyOf('Notlar'), label: 'Notlar', r, c, inside: true, below: true, long: true });
          else if (/^kontrol tarihi\b/.test(label)) part.fields.push({ key: keyOf(v), label: bare(v), r, c: (merges.find((m) => m[0] === r && m[1] === c)?.[3] ?? c) + 1 });
          else if (/^ad-?soyad\b/.test(label)) part.fields.push({ key: keyOf('Sorumlu'), label: 'Sorumlu', r, c, inside: true, below: true });
        }),
      );
      const marks = rows.findIndex((row) => row?.some((v) => clean(v) === 'e') && row.some((v) => clean(v) === 'h'));
      if (marks < 0) return part;
      const yes = rows[marks].findIndex((v) => clean(v) === 'e');
      const no = rows[marks].findIndex((v) => clean(v) === 'h');
      const note = rows[marks - 1]?.findIndex((v) => clean(v) === 'aciklama') ?? -1;
      for (let r = marks + 1; r < rows.length; r++) {
        const c = rows[r]?.findIndex((v) => /^\d+$/.test(plain(v))) ?? -1;
        if (c < 0 || !at(r, c + 1)) continue;
        const label = at(r, c + 1);
        part.questions.push({ key: keyOf(label), label, r, yes, no, note });
      }
      return part;
    }

    // Pairs of "Evet" and "Hayır", the question before them; without one, a
    // line to write another danger on.
    const headings = [];
    rows.forEach((row, r) =>
      row?.forEach((v, c) => {
        const label = clean(v);
        if (/gecerli mi/.test(label) || /^diger tehlikeler/.test(label)) {
          const applies = /gecerli mi/.test(label);
          const name = plain(v).replace(/\s*Geçerli mi.*$/i, '').replace(/\s*Yukarıda.*$/i, '');
          const g = { title: name, items: [], r, c };
          if (applies) Object.assign(g, { key: keyOf(`${name} geçerli mi`), text: String(v) });
          headings.push(g);
        }
        if (label !== 'evet') return;
        const no = row.findIndex((x, i) => i > c && clean(x) === 'hayir');
        if (no < 0) return;
        let q = c - 1;
        while (q >= 0 && !at(r, q) && clean(row[q]) !== 'hayir') q--;
        const asked = q >= 0 && !['evet', 'hayir'].includes(clean(row[q]));
        const col = asked ? q : (merges.find((m) => m[0] === r && m[3] === c - 1)?.[1] ?? 0);
        const g = headings.filter((h) => h.r < r && h.c === col).at(-1);
        g?.items.push(asked ? { key: keyOf(at(r, q)), label: at(r, q), r, yes: c, no } : { key: keyOf('Diğer tehlike'), free: true, r, c: col, yes: c, no });
      }),
    );
    part.groups = headings.filter((g) => g.items.length);
    if (part.groups.length) return part;

    const head = rows.findIndex((row) => row?.some((v) => /^gorev adimlari/.test(clean(v))));
    const team = rows.findIndex((row) => row?.some((v) => /^ekip calisanlari/.test(clean(v))));
    if (head < 0) return part;
    rows.forEach((row, r) =>
      row?.forEach((v, c) => {
        const label = clean(v);
        if (!label || merges.some((m) => m[0] <= 1 && m[2] >= r && r <= 1)) return;
        if (r < head) inside(r, c, v, dated(v));
        else if (team > 0 && r === team + 1 && /^adi soyadi/.test(label)) inside(r, c, `Ekip çalışanı ${row.slice(0, c + 1).filter((x) => plain(x)).length}`, { said: bare(v), team: true });
        else if (/^test sorumlusu ?:/.test(label)) inside(r, c, v);
      }),
    );
    const cols = rows[head].flatMap((v, c) => (plain(v) ? [c] : []));
    part.heads = cols.map((c) => at(head, c));
    for (let r = head + 1; /^\d+$/.test(at(r, cols[0] - 1)); r++) part.steps.push(cols.map((c, i) => ({ key: `${sheet}/adim ${at(r, cols[0] - 1)}/${clean(part.heads[i])}`, r, c })));
    return part;
  });
}

// What is known without asking. job: { code, tests, engineer, sample, today }.
export function riskKnown(parts, job) {
  const out = {};
  for (const p of parts)
    for (const f of p.fields) {
      const label = clean(f.label);
      const v = f.team
        ? ''
        : /proje kodu/.test(label)
          ? [job.tests, job.code].filter(Boolean).join(' / ')
          : /test adi/.test(label)
            ? job.tests
            : /^calistigi parca/.test(label)
              ? job.sample
              : /^gorevi/.test(label)
                ? 'Test Mühendisi'
                : /^(adi soyadi|test sorumlusu|sorumlu)/.test(label)
                  ? job.engineer
                  : label === 'tarih'
                    ? job.today
                    : '';
      if (v) out[f.key] = v;
    }
  return out;
}

// A permit is needed once the danger that asks for it is said to apply; ticked
// or unticked by hand, that counts.
export const permitKey = (part) => `${part.sheet}/cikti`;
export function permitOn(parts, part, values) {
  const own = values[permitKey(part)];
  if (own) return own === 'e';
  const name = clean(part.title).replace(/ formu.*$/, '');
  return parts.some((p) => p.groups.some((g) => g.key && values[g.key] === 'e' && g.items.some((i) => i.label && clean(i.label).includes(name))));
}

const dayOf = (v) => (/^(\d{4})-(\d\d)-(\d\d)$/.test(v) ? v.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3.$2.$1') : v);
const mark = (on, text) => `${on ? '☒' : '☐'} ${text}`;

// { cells: [{ sheet, ref, text, wrap }], hide: sheets not to be printed }.
// Nothing is answered that the user has not: an open question stays as it is.
export function riskCells(sheets, values) {
  const parts = riskParts(sheets);
  const cells = [];
  const hide = [];
  for (const p of parts) {
    if (p.permit && !permitOn(parts, p, values)) {
      hide.push(p.sheet);
      continue;
    }
    const put = (r, c, text, wrap = false) => text && cells.push({ sheet: p.sheet, ref: cellName(r, c), text, ...(wrap && { wrap }) });
    for (const f of p.fields) {
      const v = dayOf(values[f.key] ?? '');
      if (!v) continue;
      const said = bare(sheets[p.sheet].rows[f.r][f.c]);
      put(f.r, f.c, !f.inside ? v : `${said}${f.long ? ':\n' : f.below ? '\n' : ': '}${v}`);
    }
    for (const row of p.steps) for (const s of row) put(s.r, s.c, values[s.key], true);
    for (const g of p.groups) {
      const on = values[g.key];
      if (on) put(g.r, g.c, g.text.replace(/\(Evet\)\s*\(Hayır\)/i, `${mark(on === 'e', 'Evet')}  ${mark(on === 'h', 'Hayır')}`));
      for (const i of g.items) {
        if (i.free) put(i.r, i.c, values[`${i.key}/metin`]);
        const a = values[i.key];
        if (!a) continue;
        put(i.r, i.yes, mark(a === 'e', 'Evet'));
        put(i.r, i.no, mark(a === 'h', 'Hayır'));
      }
    }
    for (const q of p.questions) {
      if (values[q.key]) put(q.r, values[q.key] === 'e' ? q.yes : q.no, 'X');
      if (q.note >= 0) put(q.r, q.note, values[`${q.key}/metin`]);
    }
  }
  return { cells, hide };
}

// How many of the questions that count are answered: { done, all }.
export function riskProgress(parts, values) {
  const asked = parts.flatMap((p) => [
    ...p.groups.flatMap((g) => [...(g.key ? [g.key] : []), ...(values[g.key] === 'h' ? [] : g.items.filter((i) => !i.free).map((i) => i.key))]),
    ...(p.permit && permitOn(parts, p, values) ? p.questions.map((q) => q.key) : []),
  ]);
  return { done: asked.filter((k) => values[k]).length, all: asked.length };
}

// From an earlier job: what was written, not what was answered or signed for.
export function riskReuse(parts, values) {
  const keys = parts.flatMap((p) => [
    ...p.steps.flat().map((s) => s.key),
    ...p.fields.filter((f) => f.team || /^(gorevi|calistigi bolum|calisma alani)/.test(clean(f.label))).map((f) => f.key),
  ]);
  return Object.fromEntries(keys.flatMap((k) => (values[k] ? [[k, values[k]]] : [])));
}

// What riskKnown needs, from the project. code: the main project's.
export const riskJob = (p, { code, engineer, today }) => ({ code, engineer, today, sample: p.info.sample, tests: p.tests.map((t) => t.name).join(', ') || (p.once['takip|']?.name ?? '') });
