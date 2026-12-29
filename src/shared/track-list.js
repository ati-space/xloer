// The laboratory's own follow-up list in Excel ("İŞ TAKİP"): a project a row,
// how far it is, whether its papers are scanned and where it was uploaded.

import { fold } from './search.js';

const clean = (v) => fold(String(v ?? '')).replace(/\s+/g, ' ').trim();
const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// What is ticked by hand or by an upload: key -> heading.
export const MARKS = [
  { key: 'scan', label: 'Evrak tarama' },
  { key: 'server', label: 'Sunucu' },
  { key: 'mfiles', label: 'M-Files' },
];

const HEADS = { status: /^isin durumu/, scan: /taranma/, server: /^(server|sunucu)/, mfiles: /^m-? ?files/, notes: /^aciklama/ };
const statusFrom = (v) => (/iptal/.test(v) ? 'cancelled' : /bitti|tamam/.test(v) ? 'done' : /bekle/.test(v) ? 'waiting' : /aktif|devam/.test(v) ? 'active' : null);

// [{ name, status, marks: ['scan', …], notes }] from the workbook's sheets.
export function parseTrackWorkbook(sheets) {
  const out = new Map();
  for (const { rows } of sheets) {
    const at = rows.findIndex((r) => r?.some((v) => HEADS.status.test(clean(v))) && r.some((v) => HEADS.scan.test(clean(v))));
    if (at < 0) continue;
    const col = Object.fromEntries(Object.entries(HEADS).map(([k, re]) => [k, rows[at].findIndex((v) => re.test(clean(v)))]));
    for (const r of rows.slice(at + 1)) {
      // The name stands before the state, after the row's number.
      const name = text(r?.slice(0, col.status).findLast((v) => typeof v === 'string' && /\p{L}/u.test(v)));
      const said = clean(r?.[col.status]);
      if (!name || !statusFrom(said)) continue;
      const note = text(r[col.notes]);
      // "2025 - YILI" only divides the list; a state said twice says nothing new.
      const notes = /^\d{4}\s*-?\s*yili$/.test(clean(note)) || clean(note) === said ? '' : note;
      const marks = MARKS.map((m) => m.key).filter((k) => clean(r[col[k]]) === 'evet');
      const old = out.get(clean(name));
      out.set(clean(name), { name, status: statusFrom(said), marks: [...new Set([...(old?.marks ?? []), ...marks])], notes: notes || (old?.notes ?? '') });
    }
  }
  return [...out.values()];
}
