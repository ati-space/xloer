// The page on the phone: pick a project and a form, photograph its pages; the
// computer keeps them as a PDF in the project's folder (src/main/phone.js).

import { icon } from './icons.js';
import { applyTheme, confirmModal, esc, toast } from './ui.js';
import { scanDialog } from './scan-dialog.js';
import { fold } from '../../shared/search.js';
import { FORMS } from '../../shared/projects.js';

const el = document.getElementById('phone');
const key = location.hash.slice(1);
let look = null;
let openId = null;
let query = '';
let busy = false;
// The last form the computer asked for ("Resim çek" there).
let seen = null;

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

function draw() {
  const p = look?.projects.find((x) => x.id === openId);
  if (p) {
    const has = look.forms?.id === p.id ? look.forms.has : [];
    el.innerHTML = `<button type="button" class="btn ph-back" data-back>${icon('chevronRight')}Projeler</button><h1>${esc(p.name)}</h1>
      ${FORMS.map((f) => `<button type="button" class="ph-row${has.includes(f.key) ? ' has' : ''}" data-form="${f.key}">${icon(has.includes(f.key) ? 'completed' : 'notes', 20)}<b>${esc(f.label)}</b><small>Resim çek</small></button>`).join('')}`;
    return;
  }
  if (!el.querySelector('#ph-list')) {
    el.innerHTML = `<h1>Projeler</h1><input class="input" type="search" placeholder="Proje ara" aria-label="Proje ara" autocomplete="off" spellcheck="false" value="${esc(query)}"><div id="ph-list" style="display:grid;gap:8px"></div>`;
  }
  const words = fold(query).split(/\s+/).filter(Boolean);
  const list = look.projects.filter((x) => words.every((w) => fold(x.name).includes(w)));
  el.querySelector('#ph-list').innerHTML =
    [...new Set(list.map((x) => x.year))]
      .map((y) => `<h2>${y}</h2>${list.filter((x) => x.year === y).map((x) => `<button type="button" class="ph-row" data-open="${esc(x.id)}"><b>${esc(x.name)}</b>${icon('chevronRight', 18)}</button>`).join('')}`)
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
  applyTheme(look.theme, look.palette);
  const f = look.focus;
  const asked = f && f.at !== seen && !busy;
  if (asked) {
    seen = f.at;
    openId = f.id;
  }
  // Drawn again only when something changed: a tap must not lose its button.
  if (asked || JSON.stringify(look) !== before) draw();
  if (asked) scan(f.id, f.form);
}

async function scan(id, formKey) {
  if (busy) return;
  busy = true;
  try {
    const form = FORMS.find((f) => f.key === formKey);
    const pages = await scanDialog({ title: form.label, phone: true });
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
  if (d('form')) return scan(openId, d('form'));
  if (d('open')) openId = d('open');
  else if (d('back') != null) openId = null;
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
