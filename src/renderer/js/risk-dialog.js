// The risk analysis filled in on the screen, in the form's own words. Saved
// with the project; what is left open stays empty on the printed form.

import { icon } from './icons.js';
import { esc, modal, toast } from './ui.js';
import { permitKey, permitOn, riskProgress, riskReuse } from '../../shared/risk-form.js';

const nice = (title) => title.charAt(0) + title.slice(1).toLocaleLowerCase('tr');

// known: answers it starts with; saved: the project's own; earlier: { name,
// values } of the last project with one, or null. -> what to keep, or null.
export async function riskDialog({ parts, known, saved, earlier, project }) {
  const v = { ...known, ...saved };
  const val = (k) => esc(v[k] ?? '');
  const names = parts.map((p) => (p.permit ? nice(p.title) : p.steps.length ? 'Görev ve riskler' : 'Tehlike kontrol listesi'));
  const answer = (key) => `<span class="seg risk-yn" role="radiogroup"><button type="button" role="radio" data-ans="${esc(key)}" data-v="e">Evet</button><button type="button" role="radio" data-ans="${esc(key)}" data-v="h">Hayır</button></span>`;
  const field = (f) => `<label${f.long ? ' class="wide"' : ''}><span class="field-label">${esc(f.label)}</span>${f.long ? `<textarea class="input" rows="2" data-k="${esc(f.key)}">${val(f.key)}</textarea>` : `<input class="input" type="${f.date ? 'date' : 'text'}" data-k="${esc(f.key)}" value="${val(f.key)}" maxlength="200" spellcheck="false" autocomplete="off">`}</label>`;
  const partHtml = (p, n) => {
    const top = p.fields.filter((f) => !f.team && !f.long && !(p.steps.length && /sorumlusu/i.test(f.label)));
    const end = p.fields.filter((f) => !top.includes(f));
    const last = p.steps.findLastIndex((row) => row.some((s) => v[s.key]));
    return `<div data-part="${n}" ${n ? 'hidden' : ''}>
      ${p.permit ? `<label class="prj-check risk-permit"><input type="checkbox" data-permit="${n}"><span>Bu izin formu gerekli, çıktıya girsin</span></label>` : ''}
      ${top.length ? `<div class="prj-form">${top.map(field).join('')}</div>` : ''}
      ${p.steps.length ? `<div class="risk-steps"><div class="risk-step head"><span></span>${p.heads.map((h) => `<b>${esc(h)}</b>`).join('')}</div>${p.steps.map((row, i) => `<div class="risk-step" ${i > Math.max(2, last + 1) ? 'hidden' : ''}><span>${i + 1}</span>${row.map((s, c) => `<textarea class="input" rows="2" maxlength="600" data-k="${esc(s.key)}" aria-label="${esc(p.heads[c])} ${i + 1}">${val(s.key)}</textarea>`).join('')}</div>`).join('')}<button type="button" class="btn small" data-more>${icon('plus', 14)}Satır ekle</button></div>` : ''}
      ${p.groups.length ? `<div class="risk-groups">${p.groups.map((g) => `<section class="risk-group" data-group="${esc(g.key ?? '')}"><header><b>${esc(g.title)}</b>${g.key ? `<small>Geçerli mi?</small>${answer(g.key)}` : ''}</header>${g.items.map((i) => `<div class="risk-q">${i.free ? `<input class="input" type="text" data-k="${esc(`${i.key}/metin`)}" value="${val(`${i.key}/metin`)}" maxlength="120" placeholder="Başka bir tehlike" aria-label="Başka bir tehlike">` : `<span>${esc(i.label)}</span>`}${answer(i.key)}</div>`).join('')}</section>`).join('')}</div>` : ''}
      ${p.questions.length ? `<div class="risk-group risk-list">${p.questions.map((q) => `<div class="risk-q"><span>${esc(q.label)}</span>${answer(q.key)}${q.note >= 0 ? `<input class="input" type="text" data-k="${esc(`${q.key}/metin`)}" value="${val(`${q.key}/metin`)}" maxlength="90" placeholder="Açıklama" aria-label="Açıklama">` : ''}</div>`).join('')}</div>` : ''}
      ${end.length ? `<div class="prj-form">${end.map(field).join('')}</div>` : ''}</div>`;
  };
  const body = document.createElement('div');
  body.className = 'risk';
  const draw = (open = 0) => {
    body.innerHTML = `<div class="risk-top"><div class="seg" role="tablist">${names.map((x, n) => `<button type="button" role="tab" data-to="${n}">${esc(x)}</button>`).join('')}</div><span class="flex"></span><span class="muted small" data-count></span>${earlier ? `<button type="button" class="btn small" data-reuse title="${esc(earlier.name)}">${icon('copy', 14)}Önceki projeden getir</button>` : ''}</div>${parts.map(partHtml).join('')}<p class="hint">Evet/Hayır soruları kendiliğinden yanıtlanmaz. Boş bıraktıkların çıktıda da boş kalır; imzalar kâğıtta atılır.</p>`;
    show(open);
    sync();
  };
  const show = (n) => {
    for (const x of body.querySelectorAll('[data-part]')) x.hidden = Number(x.dataset.part) !== n;
    for (const x of body.querySelectorAll('[data-to]')) x.setAttribute('aria-selected', String(Number(x.dataset.to) === n));
  };
  const sync = () => {
    for (const x of body.querySelectorAll('[data-ans]')) x.setAttribute('aria-checked', String(v[x.dataset.ans] === x.dataset.v));
    for (const x of body.querySelectorAll('[data-group]')) x.classList.toggle('off', v[x.dataset.group] === 'h');
    for (const x of body.querySelectorAll('[data-permit]')) {
      x.checked = permitOn(parts, parts[x.dataset.permit], v);
      x.closest('[data-part]').classList.toggle('off', !x.checked);
    }
    const { done, all } = riskProgress(parts, v);
    body.querySelector('[data-count]').textContent = `${done}/${all} soru yanıtlandı`;
  };
  body.addEventListener('input', (e) => {
    if (e.target.dataset.k) v[e.target.dataset.k] = e.target.value;
  });
  body.addEventListener('change', (e) => {
    const n = e.target.dataset.permit;
    if (n == null) return;
    v[permitKey(parts[n])] = e.target.checked ? 'e' : 'h';
    sync();
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.to) return show(Number(b.dataset.to));
    if (b.dataset.more != null) {
      const next = body.querySelector('.risk-step[hidden]');
      if (next) next.hidden = false;
      if (!body.querySelector('.risk-step[hidden]')) b.hidden = true;
      return next?.querySelector('textarea').focus();
    }
    if (b.dataset.reuse != null) {
      const from = riskReuse(parts, earlier.values);
      for (const [k, x] of Object.entries(from)) if (!v[k] || v[k] === known[k]) v[k] = x;
      draw(Number(body.querySelector('[data-to][aria-selected="true"]').dataset.to));
      return void toast(`“${earlier.name}” projesindeki adımlar, riskler ve ekip geldi. Evet/Hayır yanıtları gelmez.`, { timeout: 7000 });
    }
    // A second click takes the answer back.
    if (b.dataset.ans) {
      v[b.dataset.ans] = v[b.dataset.ans] === b.dataset.v ? '' : b.dataset.v;
      sync();
    }
  });
  draw();
  const ok = await modal({ title: `İş öncesi risk analizi · ${project}`, body, className: 'risk-modal', sticky: true, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Kaydet', primary: true, value: true }] });
  if (!ok) return null;
  // What is known by itself is not kept, so that it follows the project.
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()]).filter(([k, x]) => (known[k] ?? '') !== x));
}
