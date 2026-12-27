// "Cihazlar": the laboratory's equipment and its calibration dates, picked from
// in each project for the report's equipment table.

import { icon } from './icons.js';
import * as A from './actions.js';
import { confirmModal, esc, modal, toast } from './ui.js';
import { fold } from '../../shared/search.js';
import { readWorkbook } from '../../shared/xlsx.js';
import { allCategories, bothNames, byCategory, calState, categoryOf, dayText, guessCategory, instrumentName, parseInstrumentWorkbook } from '../../shared/instruments.js';
import { todayStr } from '../../shared/store.js';
import { inflateRaw } from './inflate.js';
import { isMachine, systemName } from '../../shared/project-facts.js';

const CAL = { over: ['over', 'Geçmiş'], soon: ['soon', 'Yaklaşıyor'] };

export function calChip(i) {
  const [cls, label] = CAL[calState(i, todayStr())] ?? [];
  return `<span class="ins-cal${cls ? ` ${cls}` : ''}">${i.cal ? dayText(i.cal) : 'N/A'}${label ? `<small>${label}</small>` : ''}</span>`;
}

export const instrumentText = (i) => fold([i.name, i.nameEn, i.brand, i.serial, i.note, categoryOf(i)].join(' '));
export const sortedInstruments = (list) => [...list].sort((a, b) => instrumentName(a).localeCompare(instrumentName(b), 'tr', { numeric: true }) || a.brand.localeCompare(b.brand, 'tr', { numeric: true }) || a.serial.localeCompare(b.serial, 'tr', { numeric: true }));

const FILTERS = [
  ['all', 'Tümü', () => true],
  ['soon', 'Yaklaşan', (i) => calState(i, todayStr()) === 'soon'],
  ['over', 'Geçmiş', (i) => calState(i, todayStr()) === 'over'],
];

export function createInstrumentsView(el, { onToggleSidebar }) {
  let state = null;
  let query = '';
  let filter = 'all';
  // null: every category.
  let category = null;

  el.innerHTML = `
    <header class="inv-head">
      <button type="button" class="icon-btn" data-i="sidebar" title="Kenar çubuğunu aç/kapat">${icon('menu')}</button>
      <div class="hd-title"><h1 class="list-title"><span class="name">Cihazlar</span></h1></div>
      <button type="button" class="btn" data-i="excel">${icon('upload', 15)}Excel’den al</button>
      <button type="button" class="btn primary hd-new" data-i="new">+ Yeni cihaz</button>
    </header>
    <div class="inv-tools">
      <label class="search-box">${icon('search')}<input type="search" placeholder="Cihaz, marka veya seri no ara" spellcheck="false" autocomplete="off" aria-label="Cihaz ara"></label>
      <label class="inv-order" title="Gösterilecek kategori"><span>Kategori</span><select data-category></select></label>
      <div class="seg" role="radiogroup" aria-label="Kalibrasyon"></div>
    </div>
    <div class="inv-body scroll"><div class="ins-table" role="table" aria-label="Cihazlar"></div><p class="empty" hidden></p></div>
    <input type="file" accept=".xlsx,.xlsm" hidden>`;
  const $ = (s) => el.querySelector(s);
  const search = $('input[type="search"]');
  const picker = $('input[type="file"]');

  function draw() {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const groups = byCategory(state.instruments);
    if (!groups.some(([c]) => c === category)) category = null;
    $('[data-category]').innerHTML = `<option value="">Tümü (${state.instruments.length})</option>${groups.map(([c, l]) => `<option value="${esc(c)}"${c === category ? ' selected' : ''}>${esc(c)} (${l.length})</option>`).join('')}`;
    const found = state.instruments.filter((i) => (!category || categoryOf(i) === category) && words.every((w) => instrumentText(i).includes(w)));
    const list = sortedInstruments(found.filter(FILTERS.find(([k]) => k === filter)[2]));
    $('.seg').innerHTML = FILTERS.map(([k, label, fn]) => `<button type="button" role="radio" aria-checked="${k === filter}" data-filter="${k}">${label} <span class="muted small">${found.filter(fn).length}</span></button>`).join('');
    $('.ins-table').innerHTML = list.length
      ? `<div class="ins-row head" role="row"><span>Cihaz</span><span>Marka / model</span><span>Seri no</span><span>Kalibrasyon geçerlilik</span><span></span></div>${byCategory(list)
          .map(([c, items]) => `<div class="ins-group" role="rowgroup">${esc(c)}<span>${items.length}</span></div>${items.map(rowHtml).join('')}`)
          .join('')}`
      : '';
    $('.empty').hidden = list.length > 0;
    $('.empty').textContent = state.instruments.length ? 'Buna uyan cihaz yok.' : 'Henüz cihaz yok. “Excel’den al” ile listenin tamamını ekle ya da “+ Yeni cihaz”a bas.';
  }

  const rowHtml = (i) => `<div class="ins-row" role="row" data-id="${esc(i.id)}">
          <button type="button" class="ins-name" data-i="edit" title="Düzenle"><b>${esc(i.name || i.nameEn)}</b><small>${esc([i.name ? i.nameEn : '', i.note].filter(Boolean).join(' · '))}</small></button>
          <span title="${esc(i.brand)}">${esc(i.brand || '-')}</span><span class="mono">${esc(i.serial || '-')}</span>${calChip(i)}
          <button type="button" class="icon-btn small" data-i="remove" title="Cihazı sil">${icon('trash', 15)}</button></div>`;

  async function edit(i = null) {
    const v = i ?? { name: '', nameEn: '', brand: '', serial: '', cal: null, note: '', category: '', system: '' };
    const body = document.createElement('div');
    body.className = 'prj-form';
    const field = (key, label) => `<label><span class="field-label">${label}</span><input class="input" data-key="${key}" type="text" value="${esc(v[key])}" spellcheck="false" autocomplete="off"></label>`;
    body.innerHTML = `${field('name', 'Türkçe adı')}${field('nameEn', 'İngilizce adı')}${field('brand', 'Marka / model')}${field('serial', 'Tip / seri numarası')}
      <label><span class="field-label">Kalibrasyon geçerlilik tarihi</span><input class="input" data-key="cal" type="date" value="${esc(v.cal ?? '')}"></label>${field('note', 'Not')}
      <label><span class="field-label">Kategori</span><select class="input" data-key="category"><option value=""></option>${allCategories(state.instruments).map((c) => `<option value="${esc(c)}"${c === v.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}<option value="+">+ Yeni kategori…</option></select></label>
      <label hidden><span class="field-label">Yeni kategorinin adı</span><input class="input" data-new-category type="text" maxlength="60" spellcheck="false" autocomplete="off"></label>
      <label data-system hidden><span class="field-label">Faturadaki adı</span><select class="input" data-key="system"><option value=""></option>${[...new Set([...state.devices.map((d) => d.name), v.system].filter(Boolean))].map((d) => `<option${d === v.system ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>`;
    const box = (key) => body.querySelector(`[data-key="${key}"]`);
    const own = body.querySelector('[data-new-category]');
    const showGuess = () => {
      box('category').options[0].textContent = `Otomatik (${guessCategory({ name: box('name').value, nameEn: box('nameEn').value })})`;
      // Only what is charged by the day has a name on invoices.
      const now = { name: box('name').value.trim(), nameEn: box('nameEn').value.trim(), brand: box('brand').value.trim(), category: box('category').value };
      body.querySelector('[data-system]').hidden = !isMachine(now);
      box('system').options[0].textContent = `Otomatik (${systemName(now, state.devices)})`;
    };
    showGuess();
    body.addEventListener('input', showGuess);
    const read = () => {
      const patch = Object.fromEntries([...body.querySelectorAll('[data-key]')].map((x) => [x.dataset.key, x.value]));
      if (patch.category === '+') {
        const typed = own.value.trim();
        patch.category = allCategories(state.instruments).find((c) => fold(c) === fold(typed)) ?? typed;
      }
      return patch;
    };
    // The other language fills itself in when the name is a known one.
    body.addEventListener('change', (e) => {
      const key = e.target.dataset.key;
      if (key === 'category') {
        own.parentElement.hidden = e.target.value !== '+';
        if (e.target.value === '+') own.focus();
        showGuess();
      }
      if (key !== 'name' && key !== 'nameEn') return;
      const other = key === 'name' ? 'nameEn' : 'name';
      if (!box(other).value.trim()) box(other).value = bothNames(e.target.value)[other];
      showGuess();
    });
    const patch = await modal({
      title: i ? 'Cihazı düzenle' : 'Yeni cihaz',
      body,
      className: 'prj-modal',
      buttons: [
        { label: 'Vazgeç', value: null },
        { label: 'Kaydet', primary: true, value: read },
      ],
    });
    if (!patch) return;
    if (!patch.name.trim() && !patch.nameEn.trim()) return toast('Cihaz adı boş olamaz.', { error: true });
    A.run({ type: 'instrument/save', id: i?.id ?? null, patch });
  }

  async function remove(i) {
    const used = state.projects.filter((p) => p.instruments.includes(i.id)).length;
    const ok = await confirmModal({ title: 'Cihaz silinsin mi?', message: `“${instrumentName(i)}${i.serial ? ` · ${i.serial}` : ''}” listeden silinir.${used ? ` ${used} projenin cihaz listesinden de çıkar.` : ''} Hazırlanmış raporlar değişmez.`, okLabel: 'Sil', danger: true });
    if (ok) A.run({ type: 'instrument/remove', id: i.id });
  }

  async function importFile(file) {
    if (!/\.xls[xm]$/i.test(file.name)) return toast('Yalnızca Excel (.xlsx) dosyaları alınır.', { error: true });
    let items;
    try {
      items = parseInstrumentWorkbook(await readWorkbook(new Uint8Array(await file.arrayBuffer()), inflateRaw));
    } catch (err) {
      return toast(err.message || 'Excel dosyası okunamadı.', { error: true });
    }
    if (!items.length) return toast('Dosyada cihaz bulunamadı: “Equipment Name” veya “Ekipman Adı” başlıklı tablolar aranıyor.', { error: true, timeout: 8000 });
    const r = await A.run({ type: 'instrument/import', items });
    if (r) toast(`${[r.added && `${r.added} cihaz eklendi`, r.updated && `${r.updated} cihaz güncellendi`, r.same && `${r.same} cihaz aynıydı`].filter(Boolean).join(', ')}.`, { timeout: 7000 });
  }

  el.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) {
      filter = f.dataset.filter;
      return draw();
    }
    const i = state.instruments.find((x) => x.id === e.target.closest('[data-id]')?.dataset.id);
    switch (e.target.closest('[data-i]')?.dataset.i) {
      case 'sidebar':
        return onToggleSidebar();
      case 'new':
        return edit();
      case 'excel':
        return picker.click();
      case 'edit':
        return edit(i);
      case 'remove':
        return remove(i);
    }
  });
  $('[data-category]').addEventListener('change', (e) => {
    category = e.target.value || null;
    draw();
  });
  search.addEventListener('input', () => {
    query = search.value;
    draw();
  });
  picker.addEventListener('change', () => {
    const file = picker.files[0];
    picker.value = '';
    if (file) importFile(file);
  });

  return {
    render(next) {
      state = next;
      draw();
    },
    addNew: () => edit(),
    importFile,
    focusFilter() {
      search.focus();
      search.select();
    },
    dropLabel: { title: 'Cihaz listesini bırak', text: 'Excel’deki cihazlar eklenir; seri numarası aynı olanların kalibrasyon tarihi güncellenir.' },
  };
}
