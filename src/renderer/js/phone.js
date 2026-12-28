// The page on the phone: the headings of the project open on the computer (or
// one picked here). A tap opens the camera; the computer keeps the pages as a
// PDF in the project's folder (src/main/phone.js).

import { icon } from './icons.js';
import { applyTheme, confirmModal, esc, toast } from './ui.js';
import { scanDialog } from './scan-dialog.js';
import { fold } from '../../shared/search.js';
import { FORMS } from '../../shared/projects.js';

const el = document.getElementById('phone');
const KEY = 'xloer-key';
let key = location.hash.slice(1);
// Opened without the code's address: the key read last time.
try {
  if (key) localStorage.setItem(KEY, key);
  else key = localStorage.getItem(KEY) ?? '';
} catch {}
let look = null;
let openId = null;
let query = '';
let busy = false;
// The last form the computer asked for ("Resim çek" there).
let seen = null;
// The project the computer had open when this page last followed it.
let followed = null;

async function ask(url, options = {}) {
  let res;
  try {
    res = await fetch(url, { ...options, headers: { ...options.headers, 'X-Key': key } });
  } catch {
    throw new Error('Bilgisayara ulaşılamıyor. Xloer açık ve telefon aynı Wi-Fi’da olmalı.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Bilgisayar yanıt vermedi');
  return body;
}

const formsOf = (id) => look.forms?.[id] ?? [];
const countOf = (id) => `${formsOf(id).length}/${FORMS.length}`;

function draw() {
  const top = look?.projects.find((x) => x.id === openId || x.parts.some((q) => q.id === openId));
  if (top) {
    const part = top.parts.find((q) => q.id === openId);
    const p = part ?? top;
    const has = formsOf(p.id);
    el.innerHTML = `<button type="button" class="btn ph-back" data-back="${part ? esc(top.id) : ''}">${icon('chevronRight')}${part ? 'Alt projeler' : 'Projeler'}</button>
      <h1>${esc(p.name)}</h1>${part ? `<p class="ph-of">${esc(top.name)}</p>` : ''}
      ${!part && top.parts.length ? `<h2>Alt projeler</h2>${top.parts.map((q) => `<button type="button" class="ph-row" data-open="${esc(q.id)}">${icon('folder', 20)}<b>${esc(q.name)}</b><small>${countOf(q.id)} belge</small>${icon('chevronRight', 18)}</button>`).join('')}` : ''}
      <h2>${!part && top.parts.length ? 'Ortak belgeler' : 'Belgeler'} · ${countOf(p.id)}</h2>
      ${FORMS.map((f) => `<button type="button" class="ph-row${has.includes(f.key) ? ' has' : ''}" data-form="${f.key}">${icon(has.includes(f.key) ? 'completed' : 'notes', 20)}<b>${esc(f.label)}</b><small>${has.includes(f.key) ? 'Yeniden çek' : 'Çek'}</small></button>`).join('')}`;
    return;
  }
  if (!el.querySelector('#ph-list')) {
    el.innerHTML = `<h1>Projeler</h1><input class="input" type="search" placeholder="Proje ara" aria-label="Proje ara" autocomplete="off" spellcheck="false" value="${esc(query)}"><div id="ph-list" style="display:grid;gap:8px"></div>`;
  }
  const words = fold(query).split(/\s+/).filter(Boolean);
  const list = look.projects.filter((x) => words.every((w) => fold([x.name, ...x.parts.map((q) => q.name)].join(' ')).includes(w)));
  el.querySelector('#ph-list').innerHTML =
    [...new Set(list.map((x) => x.year))]
      .map((y) => `<h2>${y}</h2>${list.filter((x) => x.year === y).map((x) => `<button type="button" class="ph-row" data-open="${esc(x.id)}"><b>${esc(x.name)}</b>${x.parts.length ? `<small>${x.parts.length} alt proje</small>` : ''}${icon('chevronRight', 18)}</button>`).join('')}`)
      .join('') || '<p class="empty">Proje yok.</p>';
}

async function refresh() {
  if (busy || document.hidden) return;
  const before = JSON.stringify(look);
  try {
    look = await ask(`/api/look${openId ? `?open=${openId}` : ''}`);
  } catch (err) {
    if (!look) el.innerHTML = `<h1>Xloer</h1><p class="empty">${esc(err.message)}</p>`;
    return;
  }
  applyTheme(look.theme);
  const f = look.focus;
  const asked = f && f.at !== seen && !busy;
  const follow = !busy && look.current && look.current !== followed;
  if (follow) openId = followed = look.current;
  if (asked) {
    seen = f.at;
    openId = f.id;
  }
  // Drawn again only when something changed: a tap must not lose its button.
  if (asked || follow || JSON.stringify(look) !== before) draw();
  // Its forms were not asked for yet.
  if ((asked || follow) && !look.forms?.[openId]) refresh();
  if (asked) scan(f.id, f.form);
}

// tapped: here, not asked for by the computer.
async function scan(id, formKey, tapped = false) {
  if (busy) return;
  busy = true;
  try {
    const form = FORMS.find((f) => f.key === formKey);
    const pages = await scanDialog({ title: form.label, phone: true, direct: tapped });
    if (!pages) return;
    // The pages are only here until they arrive: never dropped unasked.
    for (;;) {
      const done = toast('Bilgisayara gönderiliyor…', { timeout: 600000 });
      try {
        const r = await ask(`/api/projects/${id}/forms/${formKey}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Sizes': pages.map((x) => x.length).join(',') }, body: new Blob(pages) });
        done();
        toast(`“${r.name}” bilgisayara kaydedildi.`);
        return;
      } catch (err) {
        done();
        if (!(await confirmModal({ title: 'Gönderilemedi', message: `${err.message} Vazgeçersen çektiğin sayfalar silinir.`, okLabel: 'Tekrar dene' }))) return;
      }
    }
  } finally {
    busy = false;
    refresh();
  }
}

el.addEventListener('click', (e) => {
  const d = (name) => e.target.closest(`[data-${name}]`)?.dataset[name];
  if (d('form')) return scan(openId, d('form'), true);
  if (d('open')) openId = d('open');
  else if (d('back') != null) openId = d('back') || null;
  else return;
  draw();
  scrollTo(0, 0);
  refresh();
});
el.addEventListener('input', (e) => {
  query = e.target.value;
  draw();
});
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 3000);
refresh();
