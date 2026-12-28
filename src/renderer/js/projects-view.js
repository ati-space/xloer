// "Projeler": one card per project, and inside a project one tab per folder
// (teklif, fikstür, data, foto, rapor) and one for its equipment. Files are
// copied into the project's own folder on the computer; what is shown here is
// read from that folder. Data and photos are kept per test, and with the
// report's details they fill in the draft report (src/main/report.js).

import { api } from './api.js';
import { icon } from './icons.js';
import * as A from './actions.js';
import { confirmModal, esc, formatDateTime, menuAt, modal, toast } from './ui.js';
import { fold } from '../../shared/search.js';
import { DRAFT_MARK, FORMS, PROJECT_SECTIONS, PROJECT_STATUSES, REPORT_KINDS, TEST_GROUPS, formOf, groupOf, placeForYear, isReportFile, projectYear, reportLang, sectionOf, siblingYear } from '../../shared/projects.js';
import { byCategory, calState, dayText, instrumentName, parseDay } from '../../shared/instruments.js';
import { todayStr } from '../../shared/store.js';
import { invoiceRows, knownCustomers, projectCustomer, reportInfo } from '../../shared/project-facts.js';
import { customerKey } from '../../shared/customers.js';
import { isImageFile, scanDialog } from './scan-dialog.js';
import { phoneDialog } from './phone-dialog.js';
import { createProjectsDash } from './projects-dash.js';
import { testKinds } from '../../shared/project-stats.js';
import { calChip, instrumentText, sortedInstruments } from './instruments-view.js';

// Which projects to show, and how.
const PROJECT_FILTERS = [{ id: 'all', label: 'Tümü', test: () => true }, ...PROJECT_STATUSES.map((s) => ({ id: s.id, label: s.group, test: (p) => p.status === s.id }))];
const FILTER_KEY = 'xloer-project-filter';
const YEAR_KEY = 'xloer-project-year';
const LOOK_KEY = 'xloer-project-look';
const SCREEN_KEY = 'xloer-project-screen';
const ROOT_KEY = 'xloer-project-root';
const LOOKS = [{ id: 'cards', label: 'Kart görünümü', icon: 'grid' }, { id: 'rows', label: 'Liste görünümü', icon: 'list' }];
const statusOf = (p) => PROJECT_STATUSES.find((s) => s.id === p.status);
const EQUIPMENT = 'cihazlar';
const TABS = PROJECT_SECTIONS.flatMap((s) => (s.key === 'form' ? [{ key: EQUIPMENT, label: 'Cihazlar' }, s] : [s]));
// These two are divided into the project's tests.
const PER_TEST = ['data', 'foto'];

function formatSize(n) {
  if (n == null) return 'Klasör';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ${units[i]}`;
}

// onOpen(id): show that project, or the list for null.
export function createProjectsView(el, { onOpen, onSettings, onInstruments, onInvoice }) {
  let state = null;
  let openId = null;
  let tab = PROJECT_SECTIONS[0].key;
  let query = '';
  let filter = 'all';
  let look = 'cards';
  // 'list', or 'dash' for the Pano.
  let screen = 'list';
  // As on Faturalar: one year's projects, or all (null).
  let year = null;
  // One customer's projects (customerKey), or all ('').
  let customer = '';
  try {
    year = Number(localStorage.getItem(YEAR_KEY)) || null;
    const kept = localStorage.getItem(FILTER_KEY);
    if (PROJECT_FILTERS.some((f) => f.id === kept)) filter = kept;
    if (localStorage.getItem(LOOK_KEY) === 'rows') look = 'rows';
    if (localStorage.getItem(SCREEN_KEY) === 'dash') screen = 'dash';
  } catch {}
  // What the device list of a project is searched for.
  let deviceQuery = '';
  // What each project's folder held when last read: id -> { exists, sections, tests }.
  const scans = new Map();
  // Report templates and examples: kind -> { sablon, ornek }.
  let templates = null;
  // The usual texts per test, kept next to the templates.
  let texts = [];
  // Small pictures of photos: key -> data: URL ('' when there is none).
  const thumbs = new Map();
  // Projects being closed by themselves right now (see closeFinished).
  const closing = new Set();
  let shown = false;

  el.innerHTML = `
    <div class="prj-list">
      <header class="inv-head">
        <div class="hd-title"><h1 class="list-title"><span class="name">Projeler</span></h1></div>
        <div class="seg inv-tabs" role="radiogroup" aria-label="Ekran" id="prj-screen"><button type="button" role="radio" data-screen="list">Liste</button><button type="button" role="radio" data-screen="dash">Pano</button></div>
        <div class="seg prj-look" role="radiogroup" aria-label="Görünüm" id="prj-look">${LOOKS.map((l) => `<button type="button" role="radio" data-look="${l.id}" title="${l.label}" aria-label="${l.label}">${icon(l.icon, 16)}</button>`).join('')}</div>
        <button type="button" class="btn primary hd-new" data-p="new">+ Yeni proje</button>
      </header>
      <div class="inv-tools">
        <label class="search-box">${icon('search')}<input id="prj-filter" type="search" placeholder="Proje ara" title="Proje adı, müşteri veya açıklama" spellcheck="false" autocomplete="off" aria-label="Proje ara"></label>
        <label class="inv-order" title="Gösterilecek yıl"><span>Yıl</span><select id="prj-year"></select></label>
        <label class="inv-order"><span>Müşteri</span><select id="prj-customer"></select></label>
        <div class="seg" role="radiogroup" aria-label="Durum" id="prj-status"></div>
        <span class="flex"></span>
        <button type="button" class="link-btn inv-xlsx" data-p="find" title="Bilgisayardaki proje klasörlerini listeye al">${icon('folder', 14)}Klasörden al</button>
      </div>
      <div class="inv-body scroll"><div class="prj-grid" id="prj-grid"></div><p class="empty" id="prj-empty" hidden></p></div>
      <div class="dash prj-dash" id="prj-dash"></div>
    </div>
    <div class="prj-one" id="prj-one"></div>`;
  const $ = (s) => el.querySelector(s);
  const search = $('#prj-filter');
  const dash = createProjectsDash($('#prj-dash'), {
    onYear: (y) => (setYear(y === year ? null : y), drawList()),
    onCustomer: (key) => ((customer = key === customer ? '' : key), drawList()),
  });

  function setFilter(id) {
    filter = id;
    try {
      localStorage.setItem(FILTER_KEY, id);
    } catch {}
  }

  function setLook(id) {
    look = id;
    try {
      localStorage.setItem(LOOK_KEY, id);
    } catch {}
  }

  function setScreen(id) {
    screen = id;
    try {
      localStorage.setItem(SCREEN_KEY, id);
    } catch {}
  }

  function setYear(y) {
    year = y;
    try {
      if (y) localStorage.setItem(YEAR_KEY, String(y));
      else localStorage.removeItem(YEAR_KEY);
    } catch {}
  }

  const project = (id) => state?.projects.find((p) => p.id === id) ?? null;
  // Read from the titles once per state: there can be many hundreds of projects.
  let readFrom = null;
  let customers = new Map();
  let known = [];
  function customerOf(p) {
    if (readFrom !== state) {
      readFrom = state;
      known = knownCustomers(state);
      customers = new Map();
    }
    if (!customers.has(p.id)) customers.set(p.id, projectCustomer(p, known));
    return customers.get(p.id);
  }
  // Of the year and customer chosen above the list.
  const matches = (p) => (!year || projectYear(p) === year) && (!customer || customerKey(customerOf(p)) === customer);
  // One taken over from the computer keeps its reports' names; others are read.
  const reportsOf = (p) => (p.archived ? p.reports : (scans.get(p.id)?.sections.rapor ?? []).filter((f) => !f.dir && isReportFile(f.name) && !f.name.includes(DRAFT_MARK)).map((f) => f.name));
  const testFiles = (id, testId, group) => scans.get(id)?.tests[testId]?.[group] ?? [];
  function count(id, key) {
    if (key === EQUIPMENT) return project(id).instruments.length;
    const own = PER_TEST.includes(key) ? project(id).tests.flatMap((t) => TEST_GROUPS.filter((g) => g.section === key).flatMap((g) => testFiles(id, t.id, g.key))) : [];
    return (scans.get(id)?.sections[key].length ?? 0) + own.length;
  }
  // A draft made by Xloer is not yet the project's report.
  const hasFiles = (id, key) => (key === 'rapor' ? !!scans.get(id)?.sections.rapor.some((f) => !f.name.includes(DRAFT_MARK)) : count(id, key) > 0);
  const filled = (id) => PROJECT_SECTIONS.filter((s) => hasFiles(id, s.key)).length;

  // ---------------------------------------------------------------- reading folders

  async function scan(ids) {
    if (!api.projects) return;
    await Promise.all([
      ...ids.map(async (id) => {
        const r = await api.projects.scan(id);
        if (r.ok) scans.set(id, r);
      }),
      openId &&
        api.projects.templates().then((r) => {
          if (r.ok) ({ kinds: templates, texts } = r);
          else toast(r.error, { error: true });
        }),
    ]);
    if (shown) draw();
    for (const id of ids) closeFinished(id);
  }

  // Something in every section: the project is finished and closes by itself,
  // unless it was reopened by hand after that.
  async function closeFinished(id) {
    const p = project(id);
    if (!p || p.status !== 'active' || p.keepOpen || filled(id) < PROJECT_SECTIONS.length || closing.has(id)) return;
    closing.add(id);
    await setStatus(p, 'done');
    closing.delete(id);
    toast(`“${p.name}” tamamlandı: bütün bölümlerinde dosya var.`, { action: { label: 'Geri al', run: () => setStatus(p, 'active') }, timeout: 8000 });
  }

  const setStatus = (p, status) => A.run({ type: 'project/update', id: p.id, patch: { status, keepOpen: status === 'active' && filled(p.id) === PROJECT_SECTIONS.length } });
  const statusItems = (p) => PROJECT_STATUSES.map((s) => ({ label: s.label, icon: s.icon, checked: p.status === s.id, action: () => p.status === s.id || setStatus(p, s.id) }));
  const rescan = () => scan(openId ? [openId] : state.projects.filter((p) => !p.archived).map((p) => p.id));

  // Files may have been added or removed in Explorer meanwhile.
  addEventListener('focus', () => shown && rescan());

  // ---------------------------------------------------------------- drawing

  function statusChip(p, more = '') {
    const missing = scans.get(p.id)?.exists === false ? `<span class="prj-chip warn">${icon('alert', 12)}Klasör yok</span>` : '';
    return `<span class="prj-chips"><button type="button" class="prj-chip st-${p.status}" data-p="status" title="Durumu değiştir">${statusOf(p).label}${icon('chevron', 12)}</button>${more}${missing}</span>`;
  }

  function reportChip(p) {
    const n = reportsOf(p).length;
    return n ? `<button type="button" class="prj-chip reports" data-p="reports" title="Raporu aç">${icon('notes', 12)}${n} rapor</button>` : '';
  }
  // The day it was made, unless its folder was copied here in another year.
  const madeText = (p) => (p.year && new Date(p.createdAt).getFullYear() !== p.year ? String(p.year) : formatDateTime(p.createdAt));

  async function openReport(p, file) {
    const r = p.archived ? await api.projects.openReport(p.id, file) : await api.projects.open(p.id, { section: 'rapor' }, file);
    if (!r.ok) toast(r.error, { error: true });
  }
  function showReports(p, at) {
    const files = reportsOf(p);
    if (files.length === 1) return openReport(p, files[0]);
    menuAt(at, [
      ...files.slice(0, 12).map((f) => ({ label: f.split(/[\\/]/).pop(), icon: 'notes', action: () => openReport(p, f) })),
      ...(files.length > 12 ? ['sep', { label: `Hepsi (${files.length})`, icon: 'folder', action: () => ((tab = 'rapor'), onOpen(p.id)) }] : []),
    ]);
  }

  function cardHtml(p) {
    return `<article class="prj-card" data-id="${esc(p.id)}">
      <header>
        <button type="button" class="prj-name" data-p="open" title="${esc(p.name)}">${esc(p.name)}</button>
        <button type="button" class="icon-btn small" data-p="menu" title="Diğer">${icon('more')}</button>
      </header>
      <span class="prj-customer">${esc(customerOf(p) || 'Müşteri yok')}</span>
      ${statusChip(p, reportChip(p) + (p.notes ? `<button type="button" class="prj-chip note" data-p="notes" title="${esc(p.notes)}">${icon('notes', 12)}Açıklama var</button>` : ''))}
      ${p.notes ? `<p class="prj-note" title="${esc(p.notes)}">${esc(p.notes)}</p>` : ''}
      <span class="prj-date">${icon('calendar', 13)}${esc(madeText(p))}</span>
    </article>`;
  }

  function rowHtml(p) {
    return `<div class="prj-row" role="row" data-id="${esc(p.id)}">
      <span role="cell"><button type="button" class="prj-name" data-p="open" title="${esc(p.name)}">${esc(p.name)}</button></span>
      <span role="cell" class="prj-customer">${esc(customerOf(p) || 'Müşteri yok')}</span>
      <span role="cell">${statusChip(p)}</span>
      <span role="cell">${reportChip(p)}</span>
      <span role="cell">${p.notes ? `<button type="button" class="prj-row-note" data-p="notes" title="${esc(p.notes)}">${icon('notes', 14)}<span>${esc(p.notes)}</span></button>` : ''}</span>
      <span role="cell" class="prj-date">${esc(madeText(p))}</span>
      <span role="cell"><button type="button" class="icon-btn small" data-p="menu" title="Diğer">${icon('more')}</button></span>
    </div>`;
  }
  const ROWS_HEAD = `<div class="prj-row head" role="row">${['Proje', 'Müşteri', 'Durum', 'Rapor', 'Açıklama', 'Açılış', ''].map((x) => `<span role="columnheader">${x}</span>`).join('')}</div>`;
  const listHtml = (list) => (look === 'rows' ? `<div class="prj-rows" role="table" aria-label="Projeler">${ROWS_HEAD}${list.map(rowHtml).join('')}</div>` : list.map(cardHtml).join(''));

  function drawList() {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const { test } = PROJECT_FILTERS.find((f) => f.id === filter);
    const years = [...new Set([...state.projects.map(projectYear), new Date().getFullYear(), ...(year ? [year] : [])])].sort((a, b) => b - a);
    $('#prj-year').innerHTML = `<option value="">Tüm yıllar</option>${years.map((y) => `<option value="${y}"${y === year ? ' selected' : ''}>${y}</option>`).join('')}`;
    const names = new Map();
    for (const p of state.projects) if (customerOf(p) && !names.has(customerKey(customerOf(p)))) names.set(customerKey(customerOf(p)), customerOf(p));
    $('#prj-customer').innerHTML = `<option value="">Tüm müşteriler</option>${[...names].sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([k, n]) => `<option value="${esc(k)}"${k === customer ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;
    const said = (p) => {
      const hay = fold(`${p.name} ${customerOf(p)} ${p.notes} ${p.reports.join(' ')}`);
      return words.every((w) => hay.includes(w));
    };
    const asked = state.projects.filter(said);
    const found = asked.filter(matches);
    const list = found.filter(test).sort((a, b) => b.createdAt - a.createdAt || b.name.localeCompare(a.name, 'tr', { numeric: true }));
    $('#prj-status').innerHTML = PROJECT_FILTERS.map((f) => `<button type="button" role="radio" aria-checked="${f.id === filter}" data-filter="${f.id}">${f.label} <span class="muted small">${found.filter(f.test).length}</span></button>`).join('');
    for (const b of $('#prj-screen').children) b.setAttribute('aria-checked', String(b.dataset.screen === screen));
    el.classList.toggle('dash-on', screen === 'dash');
    if (screen === 'dash') {
      const items = asked.filter(test).map((p) => {
        const inv = state.invoices.find((i) => i.id === p.invoiceId);
        return { project: p, customer: customerOf(p), reports: reportsOf(p).length, kinds: testKinds([p.name, ...p.tests.map((t) => t.name), ...(inv?.rows ?? []).map((r) => r.test)]) };
      });
      return dash.render({ items, year, customer, yearOf: projectYear, empty: state.projects.length ? 'Bu süzgece uyan proje yok.' : 'Henüz proje yok. “Klasörden al” ile bilgisayarındaki projeleri listeye ekle; pano kendiliğinden dolar.' });
    }
    const shownYears = [...new Set(list.map(projectYear))].sort((a, b) => b - a);
    for (const b of $('#prj-look').children) b.setAttribute('aria-checked', String(b.dataset.look === look));
    $('#prj-grid').classList.toggle('rows', look === 'rows');
    $('#prj-grid').innerHTML = shownYears
      .map((y) => [y, list.filter((p) => projectYear(p) === y)])
      .map(([y, own]) => `<h2 class="prj-year">${y}<span>${own.length} proje</span></h2>${listHtml(own)}`)
      .join('');
    const empty = $('#prj-empty');
    empty.hidden = list.length > 0;
    empty.textContent = state.projects.length ? (query ? 'Bu aramaya uyan proje yok.' : customer ? 'Bu müşterinin burada projesi yok.' : `${year ? `${year} yılında bu` : 'Bu'} durumda proje yok.`) : 'Henüz proje yok. “+ Yeni proje” ile ilkini aç ya da “Klasörden al” ile bilgisayarındaki projeleri listeye ekle.';
  }

  function reportHtml(p) {
    return `<section class="prj-report">
      <h3>Rapor hazırla</h3>
      <div class="prj-kinds">${REPORT_KINDS.map((k) => {
        const ready = templates?.[k.id].sablon.some((f) => /\.(docx|dotx)$/i.test(f.name));
        return `<button type="button" aria-pressed="${p.report === k.id}" data-kind="${k.id}"><b>${esc(k.label)}</b><span>${esc(k.lang)} · ${ready ? 'şablon hazır' : 'şablon yok'}</span></button>`;
      }).join('')}</div>
    </section>`;
  }

  // ---------------------------------------------------------------- equipment

  // The whole device list to tick from, beside the chosen ones in the report's
  // order. Devices are added and changed on the Cihazlar screen only.
  function equipmentHtml(p) {
    if (!state.instruments.length) {
      return `<section class="prj-files"><p class="empty">Cihaz listesi henüz boş. Cihazlar en soldaki Cihazlar bölümünde eklenir; sonra burada listelenir.<br><br><button type="button" class="btn" data-p="all-instruments">Cihazlar bölümünü aç</button></p></section>`;
    }
    const used = p.instruments.map((id) => state.instruments.find((i) => i.id === id)).filter(Boolean);
    return `<div class="ins-choose">
      <section class="prj-files">
        <header><h3>Cihaz listesi</h3><span class="muted small">${state.instruments.length}</span><span class="flex"></span></header>
        <div class="ins-search"><input class="input ins-find" type="search" value="${esc(deviceQuery)}" placeholder="Cihaz, marka veya seri no ara" spellcheck="false" autocomplete="off" aria-label="Cihaz ara"></div>
        <div class="ins-pick-list">${byCategory(sortedInstruments(state.instruments))
          .map(([c, items]) => `<div class="ins-pick-group"><div class="ins-group">${esc(c)}<span>${items.length}</span></div>${items.map((i) => `<label data-find="${esc(instrumentText(i))}"><input type="checkbox" data-pick="${esc(i.id)}" ${p.instruments.includes(i.id) ? 'checked' : ''}><span class="ins-name"><b>${esc(i.name || i.nameEn)}</b><small>${esc([i.brand, i.serial, i.note].filter(Boolean).join(' · '))}</small></span>${calChip(i)}</label>`).join('')}</div>`)
          .join('')}</div>
        <p class="empty" hidden>Buna uyan cihaz yok.</p>
      </section>
      <section class="prj-files ins-used">
        <header><h3>Rapora girecekler</h3><span class="muted small">${used.length}</span></header>
        ${
          used
            .map(
              (i, n) => `<div class="ins-used-row" data-ins="${esc(i.id)}"><span class="prj-no">${n + 1}</span><span class="ins-name"><b>${esc(i.name || i.nameEn)}</b><small>${esc(i.serial || i.brand)}</small></span><span class="prj-moves">${moveButtons('ins', n, used.length)}<button type="button" class="icon-btn small" data-p="ins-out" title="Projeden çıkar">${icon('x', 14)}</button></span></div>`,
            )
            .join('') || '<p class="empty">Listeden cihaz işaretle; raporun ekipman tablosuna bu sırayla yazılır.</p>'
        }
      </section>
    </div>`;
  }

  function findDevices() {
    const words = fold(deviceQuery).split(/\s+/).filter(Boolean);
    const rows = [...el.querySelectorAll('.ins-pick-list label')];
    for (const row of rows) row.hidden = !words.every((w) => row.dataset.find.includes(w));
    for (const g of el.querySelectorAll('.ins-pick-group')) g.hidden = !g.querySelector('label:not([hidden])');
    const none = el.querySelector('.ins-pick-list + .empty');
    if (none) none.hidden = rows.some((row) => !row.hidden);
  }

  const moveButtons = (what, n, total) =>
    `<button type="button" class="icon-btn small" data-p="${what}-up" title="Öne al" ${n ? '' : 'disabled'}>${icon('chevron', 14)}</button><button type="button" class="icon-btn small" data-p="${what}-down" title="Arkaya al" ${n < total - 1 ? '' : 'disabled'}>${icon('chevron', 14)}</button>`;

  // ---------------------------------------------------------------- tests

  const inOrder = (files, order = []) => {
    const at = (f) => (order.includes(f.name) ? order.indexOf(f.name) : order.length);
    return [...files].sort((a, b) => at(a) - at(b));
  };
  const thumbKey = (p, t, g, f) => [p.id, t.id, g, f.name, f.at].join('|');

  function shotHtml(p, t, g, f, n, total) {
    const key = thumbKey(p, t, g.key, f);
    const url = thumbs.get(key);
    return `<div class="prj-shot" data-file="${esc(f.name)}">
      <button type="button" class="prj-pic" data-p="open-file" title="${esc(f.name)} (aç)">${url ? `<img src="${url}" alt="">` : `<i data-thumb="${esc(key)}">${icon('notes', 22)}</i>`}</button>
      <div class="prj-shot-foot"><input class="input" data-cap="${esc(`${t.id}|${g.key}|${f.name}`)}" value="${esc(t.captions[g.key]?.[f.name] ?? '')}" placeholder="ör. X-Ekseni" title="Raporda resim yazısına eklenir" aria-label="${esc(f.name)} yazısı" spellcheck="false">${moveButtons('file', n, total)}</div>
      <small title="${esc(f.name)}">${esc(f.name)}</small></div>`;
  }

  const isPicture = (f) => /\.(png|jpe?g|bmp|gif|webp|heic|tiff?)$/i.test(f.name);

  function groupHtml(p, t, g) {
    const files = inOrder(testFiles(p.id, t.id, g.key), t.order[g.key]);
    const pics = files.filter(isPicture);
    return `<div class="prj-group" data-group="${g.key}">
      <header title="${esc(g.hint)}"><h4>${esc(g.label)}</h4><span class="muted small">${files.length || ''}</span><span class="flex"></span>
        <button type="button" class="icon-btn small" data-p="group-folder" title="Klasörde göster">${icon('external', 14)}</button>
        <button type="button" class="btn small" data-p="group-add">${icon('plus', 14)}Ekle</button></header>
      ${pics.length ? `<div class="prj-shots">${pics.map((f, n) => shotHtml(p, t, g, f, n, pics.length)).join('')}</div>` : ''}
      ${files.filter((f) => !isPicture(f)).map(fileHtml).join('')}
    </div>`;
  }

  function testsHtml(p, s) {
    const loose = scans.get(p.id)?.sections[s.key] ?? [];
    return `<div class="prj-test-bar"><button type="button" class="btn" data-p="test-new">${icon('plus', 15)}Test başlığı ekle</button></div>
      ${p.tests
        .map(
          (t, n) => `<section class="prj-files prj-test" data-test="${esc(t.id)}">
        <header><span class="prj-no">${n + 1}</span><button type="button" class="prj-test-name" data-p="test-edit" title="Test bilgilerini düzenle"><b>${esc(t.name)}</b><small>${esc([t.standard, t.duration].filter(Boolean).join(' · ') || 'Standart ve süre girilmedi')}</small></button>
          <span class="prj-chip${t.result || t.resultEn ? '' : ' warn'}">${t.result || t.resultEn ? 'Sonuç yazıldı' : 'Sonuç yok'}</span>
          <button type="button" class="btn small" data-p="test-edit">${icon('edit', 14)}Test bilgileri</button>
          <span class="prj-moves">${moveButtons('test', n, p.tests.length)}<button type="button" class="icon-btn small" data-p="test-remove" title="Testi projeden kaldır">${icon('x', 14)}</button></span></header>
        <div class="prj-groups ${s.key}">${TEST_GROUPS.filter((g) => g.section === s.key).map((g) => groupHtml(p, t, g)).join('')}</div>
      </section>`,
        )
        .join('')}
      ${loose.length || !p.tests.length ? filesHtml(s, loose, p.tests.length ? 'Teste ayrılmamış dosyalar' : `${s.label} dosyaları`) : ''}`;
  }

  // Thumbnails come one by one; a photo keeps its place meanwhile.
  let loadingThumbs = false;
  async function loadThumbs(p) {
    if (loadingThumbs) return;
    loadingThumbs = true;
    try {
      for (const t of p.tests) {
        for (const g of TEST_GROUPS) {
          for (const f of testFiles(p.id, t.id, g.key).filter(isPicture)) {
            const key = thumbKey(p, t, g.key, f);
            if (thumbs.has(key)) continue;
            if (openId !== p.id || !shown) return;
            const r = await api.projects.thumb(p.id, { section: g.section, testId: t.id, group: g.key }, f.name);
            thumbs.set(key, r.url ?? '');
            const box = r.url && el.querySelector(`[data-thumb="${CSS.escape(key)}"]`);
            if (box) box.outerHTML = `<img src="${r.url}" alt="">`;
          }
        }
      }
    } finally {
      loadingThumbs = false;
    }
  }

  // Adding a test, or its details: names, standard, procedure and result.
  async function editTest(p, t = null) {
    const v = { name: '', nameEn: '', standard: '', duration: '', procedure: '', procedureEn: '', result: '', resultEn: '', ...t };
    const usual = (name) => texts.find((x) => fold(x.name) === fold(name));
    const body = document.createElement('div');
    body.className = 'prj-form';
    const input = (key, label, more = '') => `<label><span class="field-label">${label}</span><input class="input" data-key="${key}" type="text" value="${esc(v[key])}" spellcheck="false" autocomplete="off" ${more}></label>`;
    const area = (key, label, rows, extra = '') => `<div class="wide" data-lang="${key.endsWith('En') ? 'en' : 'tr'}"><div class="prj-area-head"><span class="field-label">${label}</span><span class="flex"></span>${extra}</div><textarea class="input" rows="${rows}" data-key="${key}" aria-label="${label}">${esc(v[key])}</textarea></div>`;
    const outcomes = '<button type="button" class="btn small" data-out="pass">Hasar yok</button><button type="button" class="btn small" data-out="fail">Hasar var</button>';
    body.innerHTML = `${input('name', 'Test adı', `list="prj-tests" autofocus`)}<datalist id="prj-tests">${texts.map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>
      ${input('nameEn', 'İngilizce adı')}${input('standard', 'Test standardı')}${input('duration', 'Test süresi')}
      <div class="wide prj-area-head"><div class="seg" role="radiogroup" aria-label="Metin dili"><button type="button" role="radio" data-to="tr">Türkçe metin</button><button type="button" role="radio" data-to="en">İngilizce metin</button></div><span class="flex"></span><button type="button" class="btn small" data-fill>Hazır metni getir</button></div>
      ${area('procedure', 'Test prosedürü', 8)}${area('procedureEn', 'Test prosedürü (İngilizce)', 8)}
      ${area('result', 'Test sonucu', 4, outcomes)}${area('resultEn', 'Test sonucu (İngilizce)', 4, outcomes)}
      <p class="hint wide">Köşeli parantezli yerler ([ivme] gibi) testte doldurulacak değerlerdir; boş kalanlar taslakta sarı görünür. {standart} ve {süre} yukarıdaki bilgilerle değişir. Sonucu yalnız sen belirlersin, kendiliğinden yazılmaz.</p>`;
    const box = (key) => body.querySelector(`[data-key="${key}"]`);
    const show = (lang) => {
      for (const x of body.querySelectorAll('[data-lang]')) x.hidden = x.dataset.lang !== lang;
      for (const x of body.querySelectorAll('[data-to]')) x.setAttribute('aria-checked', String(x.dataset.to === lang));
    };
    show(reportLang(p.report));
    const fill = (force) => {
      const x = usual(box('name').value);
      if (!x) return force && toast('Bu adda hazır metin yok; listedeki test adlarından birini seç ya da metni kendin yaz.');
      for (const key of ['nameEn', 'standard', 'duration', 'procedure', 'procedureEn']) if (!box(key).value.trim()) box(key).value = x[key];
    };
    box('name').addEventListener('change', () => fill(false));
    body.addEventListener('click', (e) => {
      const to = e.target.closest('[data-to]');
      if (to) return show(to.dataset.to);
      if (e.target.closest('[data-fill]')) return fill(true);
      const out = e.target.closest('[data-out]')?.dataset.out;
      if (!out) return;
      const x = usual(box('name').value);
      if (!x) return toast('Bu test için hazır sonuç metni yok; sonucu kendin yaz.');
      box('result').value = x[out];
      box('resultEn').value = x[`${out}En`];
    });
    const test = await modal({
      title: t ? 'Test bilgileri' : 'Test başlığı ekle',
      body,
      className: 'prj-modal',
      buttons: [
        { label: 'Vazgeç', value: null },
        { label: t ? 'Kaydet' : 'Ekle', primary: true, value: () => Object.fromEntries([...body.querySelectorAll('[data-key]')].map((x) => [x.dataset.key, x.value.trim()])) },
      ],
    });
    if (!test) return;
    if (!test.name) return toast('Test adı boş olamaz.', { error: true });
    if (t) return A.run({ type: 'project/update-test', id: p.id, testId: t.id, patch: test });
    const r = await api.projects.addTest(p.id, test);
    if (!r.ok) return toast(r.error, { error: true });
    toast(`TEST › DATA ve FOTO içinde “${r.folder}” klasörü açıldı.`);
    scan([p.id]);
  }

  async function removeTest(p, t) {
    const ok = await confirmModal({ title: 'Test kaldırılsın mı?', message: `“${t.name}” ve yazdığın bilgileri projeden kaldırılır. Klasöründeki dosyalar silinmez.`, okLabel: 'Kaldır', danger: true });
    if (!ok) return;
    await A.run({ type: 'project/remove-test', id: p.id, testId: t.id });
    scan([p.id]);
  }

  // One place earlier or later among names.
  function moved(list, item, by) {
    const out = [...list];
    const i = out.indexOf(item);
    if (i < 0 || out[i + by] === undefined) return out;
    [out[i], out[i + by]] = [out[i + by], out[i]];
    return out;
  }

  // ---------------------------------------------------------------- forms

  // The forms filled in by hand, each with its scans, and other papers of the test.
  function formsHtml(p) {
    const files = scans.get(p.id)?.sections.form ?? [];
    const rest = files.filter((f) => !formOf(f.name));
    const add = `<button type="button" class="btn small" data-p="form-add">${icon('plus', 14)}Dosya ekle</button>`;
    return `<section class="prj-files prj-forms">
      <header><h3>Test takip formları</h3><span class="flex"></span><button type="button" class="link-btn" data-p="section">${icon('external', 14)}Klasörde göster</button></header>
      ${FORMS.map((f) => {
        const own = files.filter((x) => formOf(x.name) === f);
        return `<div class="prj-form-row" data-form="${f.key}"><div class="prj-form-head">${icon(own.length ? 'completed' : 'notes', 16)}<b>${esc(f.label)}</b>${f.key === 'cihaz' && p.instruments.length ? `<span class="muted small">${p.instruments.length} cihaz seçili</span>` : ''}<span class="flex"></span>
          <button type="button" class="btn small" data-p="form-scan">Resim çek</button>${add}</div>${own.map(fileHtml).join('')}</div>`;
      }).join('')}
      <div class="prj-form-row"><div class="prj-form-head">${icon('folder', 16)}<b>Diğer belgeler</b><span class="flex"></span><button type="button" class="btn small" data-p="add">${icon('plus', 14)}Dosya ekle</button></div>${rest.map(fileHtml).join('')}</div>
    </section>`;
  }

  // Pictures the window cannot read itself come decoded from the main process.
  async function decode(file) {
    const r = await api.projects.decode(file);
    if (!r.ok) throw new Error(r.error);
    const image = new Image();
    image.src = r.url;
    await image.decode();
    return image;
  }

  // Pictures are scanned into a PDF; other files are copied under the form's name.
  async function addToForm(p, key, files = []) {
    const form = FORMS.find((f) => f.key === key);
    const others = files.filter((f) => !isImageFile(f));
    const pictures = files.filter(isImageFile);
    if (others.length) reportAdded(await api.projects.addForms(p.id, key, others));
    if (files.length && !pictures.length) return;
    const pages = await scanDialog({ title: form.label, files: pictures, decode });
    if (!pages) return;
    const r = await api.projects.scanForm(p.id, key, pages);
    if (!r.ok) return toast(r.error, { error: true });
    toast(`“${r.name}” kaydedildi.`);
    scan([p.id]);
  }

  async function shootForm(p, key) {
    const r = api.phone ? await phoneDialog({ id: p.id, form: FORMS.find((f) => f.key === key) }) : 'camera';
    if (r === 'camera') addToForm(p, key);
  }
  api.phone?.onSaved(({ id, name }) => {
    toast(`Telefondan “${name}” geldi.`);
    if (project(id)) scan([id]);
  });

  function pickForForm(p, key) {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*,.heic,.pdf,.docx,.xlsx';
    input.addEventListener('change', () => input.files.length && addToForm(p, key, [...input.files]));
    input.click();
  }

  // ---------------------------------------------------------------- invoice and server

  async function toInvoice(p) {
    if (!p.tests.length) return toast('Önce Data sekmesinden test başlığı ekle; fatura satırları testlerden oluşur.', { error: true });
    const d = await api.projects.days(p.id);
    if (!d.ok) return toast(d.error, { error: true });
    const r = await A.run({ type: 'project/invoice', id: p.id, rows: invoiceRows(p, state, d.days) });
    if (!r) return;
    onInvoice(r.invoiceId);
    toast(r.created ? 'Fatura oluşturuldu.' : r.added ? `Faturaya ${r.added} satır eklendi.` : 'Faturada eklenecek yeni satır yok.');
  }
  const invoiceIdOf = (p) => (state.invoices.some((i) => i.id === p.invoiceId) ? p.invoiceId : null);

  async function send(p) {
    if (!state.settings.serverDir && !state.settings.mfilesDir) return onSettings();
    const done = toast('Aktarılıyor…', { timeout: 3600000 });
    const r = await api.projects.send(p.id);
    done();
    if (!r.ok) return toast(r.error, { error: true, timeout: 9000 });
    const clean = r.results.every((x) => !x.error && !x.conflicts.length && !x.failed.length);
    if (clean) return toast(r.results.map((x) => `${x.label}: ${x.copied ? `${x.copied} dosya aktarıldı` : 'her şey güncel'}`).join(' · '), { timeout: 6000 });
    const list = (title, items) => (items?.length ? `<b>${title}</b><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    modal({
      title: 'Aktarma sonucu',
      body: `<div class="prj-form-notes">${r.results.map((x) => `<h3>${esc(x.label)}</h3>${x.error ? `<p>${esc(x.error)}</p>` : `<p>${x.copied} dosya aktarıldı.</p>${list('Orada farklı bir sürümü olduğu için dokunulmadı', x.conflicts)}${list('Aktarılamadı', x.failed.map((f) => `${f.name}: ${f.error}`))}`}`).join('')}</div>`,
      className: 'wide',
      buttons: [{ label: 'Kapat', primary: true, value: null }],
    });
  }

  // ---------------------------------------------------------------- report

  async function makePdf(p, name) {
    const done = toast('PDF hazırlanıyor…', { timeout: 125000 });
    const r = await api.projects.pdf(p.id, name);
    done();
    if (!r.ok) return toast(r.error, { error: true, timeout: 9000 });
    toast(`“${r.name}” kaydedildi.`, { action: { label: 'Aç', run: () => open(p.id, { section: 'rapor' }, r.name) }, timeout: 8000 });
    scan([p.id]);
  }

  // What the draft will lack, besides the details in the form.
  function reportNotes(p, kind) {
    const en = reportLang(kind) === 'en';
    const out = [];
    if (!p.tests.length) out.push('Test eklenmedi (Data veya Foto sekmesinden eklenir).');
    for (const t of p.tests) {
      const miss = [!t.standard && 'standart', !t.duration && 'süre', en && !t.nameEn && 'İngilizce ad', !(en ? t.procedureEn : t.procedure) && 'prosedür', !(en ? t.resultEn : t.result) && 'sonuç', !testFiles(p.id, t.id, 'once').length && 'önce fotoğrafı', !testFiles(p.id, t.id, 'sonra').length && 'sonra fotoğrafı', !testFiles(p.id, t.id, 'veri').some(isPicture) && 'veri grafiği'].filter(Boolean);
      if (miss.length) out.push(`${t.name}: ${miss.join(', ')} yok.`);
    }
    const used = p.instruments.map((id) => state.instruments.find((i) => i.id === id)).filter(Boolean);
    if (!used.length) out.push('Cihaz seçilmedi (Cihazlar sekmesi).');
    for (const i of used) if (calState(i, todayStr()) === 'over') out.push(`${instrumentName(i)} ${i.serial}: kalibrasyon tarihi geçmiş.`);
    return out;
  }

  async function makeReport(p, kindId) {
    if (!api.projects) return toast('Rapor yalnız masaüstü uygulamasında hazırlanır.', { error: true });
    const kind = REPORT_KINDS.find((k) => k.id === kindId);
    if (p.report !== kindId) await A.run({ type: 'project/update', id: p.id, patch: { report: kindId } });
    const ready = templates?.[kindId].sablon.some((f) => /\.(docx|dotx)$/i.test(f.name));
    const notes = reportNotes(p, kindId);
    // From the project's name and photos; typed over only when wrong.
    const days = await api.projects.days(p.id);
    const known = state.invoices.map((i) => i.customer);
    const own = reportInfo({ ...p, info: {} }, days.ok ? days.days.all : null, known);
    const now = { ...own, ...Object.fromEntries(Object.entries(p.info).filter(([, v]) => v)) };
    const FOUND = [['customer', 'Müşteri'], ['orderNo', 'İstek numarası'], ['tested', 'Deney tarihi']];
    const body = document.createElement('div');
    body.className = 'prj-form';
    body.innerHTML = `${ready ? '' : '<p class="prj-form-warn wide">Bu türün Word şablonu (.docx) yüklü değil. Ayarlar › Rapor şablonları’ndan yükleyince taslak hazırlanabilir.</p>'}
      <label class="wide"><span class="field-label">Numunenin kabul tarihi</span><input class="input" type="date" data-day value="${esc(parseDay(p.info.received) ?? '')}" autofocus></label>
      <div class="prj-found wide">${FOUND.map(([k, label]) => `<label><span>${label}</span><input class="input" type="text" data-key="${k}" value="${esc(now[k])}" placeholder="${k === 'tested' ? 'fotoğraf yok' : 'başlıkta yok'}" spellcheck="false" autocomplete="off"></label>`).join('')}</div>
      ${notes.length ? `<div class="prj-form-notes wide"><b>Taslakta eksik kalacaklar</b><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}`;
    // Kept only where it differs, so later photos still move the dates.
    const read = () => ({
      ...Object.fromEntries([...body.querySelectorAll('[data-key]')].map((x) => [x.dataset.key, x.value.trim() === own[x.dataset.key] ? '' : x.value.trim()])),
      received: dayText(body.querySelector('[data-day]').value),
    });
    const r = await modal({
      title: `${kind.label} taslağı`,
      body,
      className: 'prj-modal',
      buttons: [
        { label: 'Vazgeç', value: null },
        ready ? { label: 'Taslağı oluştur', primary: true, value: () => ({ info: read(), make: true }) } : { label: 'Şablon yükle', primary: true, value: () => ({ info: read(), settings: true }) },
      ],
    });
    if (!r) return;
    await A.run({ type: 'project/update', id: p.id, patch: { info: r.info } });
    if (r.settings) return onSettings();
    const done = toast('Taslak hazırlanıyor…', { timeout: 125000 });
    const made = await api.projects.report(p.id);
    done();
    if (!made.ok) return toast(made.error, { error: true, timeout: 9000 });
    rescan();
    const list = (title, items) => (items.length ? `<b>${title}</b><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    const openIt = await modal({
      title: 'Taslak hazır',
      body: `<div class="prj-form-notes"><p>“${esc(made.name)}” projenin RAPOR klasörüne kaydedildi.</p>${list('Word’de tamamlanacak sarı yerler', made.gaps)}${list('Dikkat', made.warnings)}</div>`,
      className: 'wide',
      buttons: [
        { label: 'Kapat', value: null },
        { label: 'Word’de aç', primary: true, value: true },
      ],
    });
    if (openIt) open(p.id, { section: 'rapor' }, made.name);
  }

  // ---------------------------------------------------------------- one project

  function fileHtml(f) {
    return `<button type="button" class="prj-file" data-file="${esc(f.name)}" title="${esc(f.name)} (aç)">${icon(f.dir ? 'folder' : 'notes', 16)}<span>${esc(f.name)}</span><small>${esc(formatSize(f.size))}</small><small>${esc(formatDateTime(f.at))}</small></button>`;
  }

  function drawOne(p) {
    const box = $('#prj-one');
    const s = sectionOf(tab);
    const info = scans.get(p.id);
    const scroll = box.querySelector('.inv-body')?.scrollTop ?? 0;
    const missing = info?.exists === false;
    // Redrawing must not drop the keyboard focus.
    const a = document.activeElement;
    const key = box.contains(a) ? ['cap', 'customer', 'pick', 'tab', 'kind', 'file', 'p'].filter((k) => a.dataset[k]).map((k) => `[data-${k}="${CSS.escape(a.dataset[k])}"]`)[0] : null;
    const typed = a.dataset?.cap || a.dataset?.customer ? a.value : null;
    box.innerHTML = `
      <header class="inv-head">
        <button type="button" class="icon-btn prj-back" data-p="back" title="Projelere dön (Esc)">${icon('chevronRight')}</button>
        <div class="hd-title"><div class="hd-date prj-meta">${esc(formatDateTime(p.createdAt))}<label title="Başlıktan okunur; yanlışsa üzerine yaz. Boş bırakılırsa yine başlıktan okunur."><span>Müşteri</span><input class="input" type="text" data-customer="1" value="${esc(customerOf(p))}" list="prj-customers" spellcheck="false" autocomplete="off"></label><datalist id="prj-customers">${knownCustomers(state).map((n) => `<option value="${esc(n)}">`).join('')}</datalist></div><h1 class="list-title"><span class="name" title="${esc(p.name)}">${esc(p.name)}</span></h1></div>
        ${statusChip(p)}
        <button type="button" class="btn${p.notes ? ' has-note' : ''}" data-p="notes">${icon('notes', 15)}${p.notes ? 'Açıklama var' : 'Açıklama'}</button>
        <button type="button" class="btn" data-p="invoice">${icon('completed', 15)}${invoiceIdOf(p) ? 'Faturayı aç' : 'Fatura oluştur'}</button>
        <button type="button" class="btn" data-p="send" ${missing ? 'disabled' : ''}>${icon('upload', 15)}Aktar</button>
        <button type="button" class="btn" data-p="folder" ${missing ? 'disabled' : ''}>${icon('folder', 15)}Klasörü aç</button>
        <button type="button" class="icon-btn" data-p="menu" title="Diğer">${icon('more')}</button>
      </header>
      <div class="inv-tools">
        <div class="seg prj-tabs" role="tablist" aria-label="Proje bölümleri">${TABS.map((x) => `<button type="button" role="tab" aria-selected="${x.key === tab}" data-tab="${x.key}">${esc(x.label)} <span class="muted small">${count(p.id, x.key)}</span></button>`).join('')}</div>
      </div>
      <div class="inv-body scroll">
        ${p.notes ? `<button type="button" class="prj-notes" data-p="notes" title="Açıklamayı düzenle">${esc(p.notes)}</button>` : ''}
        ${
          missing
            ? `<div class="prj-missing">${icon('alert', 18)}<div><b>Proje klasörü bulunamadı</b><span>${esc(p.folder)}</span></div><button type="button" class="btn" data-p="relocate">Klasörü göster</button></div>`
            : tab === EQUIPMENT
              ? equipmentHtml(p)
              : PER_TEST.includes(tab)
                ? testsHtml(p, s)
                : tab === 'form'
                  ? formsHtml(p)
                : `${tab === 'rapor' ? reportHtml(p) : ''}${filesHtml(s, info?.sections[tab] ?? [], tab === 'rapor' ? 'Bu projenin raporları' : `${s.label} dosyaları`)}`
        }
      </div>`;
    box.querySelector('.inv-body').scrollTop = scroll;
    const again = key && box.querySelector(key);
    if (again && typed != null) again.value = typed;
    again?.focus();
    if (!missing && PER_TEST.includes(tab)) loadThumbs(p);
    if (!missing && tab === EQUIPMENT) findDevices();
  }

  function filesHtml(s, files, title) {
    return `<section class="prj-files">
      <header><h3>${esc(title)}</h3><span class="muted small mono" title="Dosyaların kopyalandığı klasör">${esc(s.path.join(' › '))}</span><span class="flex"></span>
        <button type="button" class="link-btn" data-p="section">${icon('external', 14)}Klasörde göster</button>
        <button type="button" class="btn small" data-p="add">${icon('plus', 14)}Dosya ekle</button></header>
      ${files.map((f) => (s.key === 'rapor' && /\.docx?$/i.test(f.name) ? `<div class="prj-doc">${fileHtml(f)}<button type="button" class="btn small" data-p="pdf" data-doc="${esc(f.name)}">PDF’e bas</button></div>` : fileHtml(f))).join('') || '<p class="empty">Henüz dosya yok.</p>'}
    </section>`;
  }

  function draw() {
    const p = project(openId);
    el.classList.toggle('one', !!p);
    el.dataset.open = p?.id ?? '';
    if (p) drawOne(p);
    else drawList();
  }

  function render(next, id) {
    state = next;
    const entered = !shown || openId !== id;
    shown = true;
    openId = id && project(id) ? id : null;
    const unread = state.projects.filter((p) => !scans.has(p.id) && (!p.archived || p.id === id)).map((p) => p.id);
    draw();
    if (entered && openId && project(openId).archived) tab = 'rapor';
    if (entered) rescan();
    else if (unread.length) scan(unread);
  }

  // ---------------------------------------------------------------- actions

  async function newProject() {
    if (!api.projects) return toast('Proje klasörleri yalnız masaüstü uygulamasında oluşturulur.', { error: true });
    const thisYear = new Date().getFullYear();
    // With a year chosen on the screen, that year's folder.
    let root = year ? siblingYear(state.settings.projectsDir, year) : placeForYear(state.settings.projectsDir, thisYear);
    const known = knownCustomers(state);
    const body = document.createElement('div');
    body.innerHTML = `<label class="field-label" for="prj-new-name">Proje adı</label>
      <input class="input" id="prj-new-name" type="text" maxlength="100" autofocus spellcheck="false" autocomplete="off">
      <label class="field-label spaced" for="prj-new-customer">Müşteri</label>
      <input class="input" id="prj-new-customer" type="text" maxlength="100" list="prj-new-customers" spellcheck="false" autocomplete="off">
      <datalist id="prj-new-customers">${known.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <span class="field-label spaced">Konum</span>
      <div class="prj-dir"><span></span><button type="button" class="btn small">Değiştir</button></div>`;
    const name = body.querySelector('#prj-new-name');
    const forWhom = body.querySelector('#prj-new-customer');
    const show = () => (body.querySelector('.prj-dir span').textContent = root || 'Henüz seçilmedi');
    show();
    // Read from the title until one is typed.
    let own = false;
    const guess = () => projectCustomer({ name: name.value.trim() }, known);
    name.addEventListener('input', () => own || (forWhom.value = guess()));
    forWhom.addEventListener('input', () => (own = !!forWhom.value.trim()));
    body.querySelector('button').addEventListener('click', async () => {
      root = (await api.projects.pickDir(root)) ?? root;
      show();
      name.focus();
    });
    const typed = await modal({
      title: 'Yeni proje',
      body,
      buttons: [
        { label: 'Vazgeç', value: null },
        { label: 'Oluştur', primary: true, value: () => ({ name: name.value.trim(), customer: forWhom.value.trim() === guess() ? '' : forWhom.value.trim() }) },
      ],
    });
    if (!typed) return;
    if (!typed.name) return toast('Proje adı boş olamaz.', { error: true });
    if (!root) root = await api.projects.pickDir('');
    if (!root) return;
    const r = await api.projects.create(typed.name, root, typed.customer);
    if (!r.ok) return toast(r.error, { error: true });
    // The first place chosen becomes the usual one (Ayarlar › Projeler).
    if (!state.settings.projectsDir) await A.run({ type: 'settings/update', patch: { projectsDir: root } });
    tab = PROJECT_SECTIONS[0].key;
    // The new one must be among those shown.
    if (filter !== 'all') setFilter('active');
    customer = '';
    if (year) setYear(projectYear({ folder: r.folder, createdAt: Date.now() }));
    toast(`“${r.folder.split(/[\\/]/).pop()}” klasörü oluşturuldu.`);
    onOpen(r.id);
  }

  // Projects already on the computer: looked for in a folder, chosen by year.
  async function takeOver() {
    if (!api.projects) return toast('Klasörler yalnız masaüstü uygulamasında okunur.', { error: true });
    let last = '';
    try {
      last = localStorage.getItem(ROOT_KEY) ?? '';
    } catch {}
    const r = await api.projects.find(last);
    if (!r.ok) return toast(r.error, { error: true });
    if (!r.root) return;
    try {
      localStorage.setItem(ROOT_KEY, r.root);
    } catch {}
    const key = (folder) => folder.replace(/[\\/]+/g, '\\').toLocaleLowerCase('tr');
    const have = new Set(state.projects.map((p) => key(p.folder)));
    const fresh = r.found.filter((p) => !have.has(key(p.folder)));
    const old = r.found.filter((p) => have.has(key(p.folder)));
    if (!r.found.length) return toast('Bu klasörde proje bulunamadı. İçinde yıl klasörleri (2025, 2026…) olan klasörü seçin.', { error: true, timeout: 8000 });
    const sure = fresh.filter((p) => p.sure);
    const doubt = fresh.filter((p) => !p.sure);
    const years = [...new Set(sure.map((p) => p.year))];
    const reported = (list) => list.filter((p) => p.reports.length).length;
    const body = document.createElement('div');
    body.className = 'prj-take';
    body.innerHTML = `<p class="hint">${esc(r.root)}</p>
      ${sure.length ? `<div class="prj-take-list">${years.map((y) => {
        const own = sure.filter((p) => p.year === y);
        return `<label><input type="checkbox" data-year="${y}" checked><b>${y}</b><span>${own.length} proje</span><span class="muted">${reported(own)} projede rapor var</span></label>`;
      }).join('')}</div>` : '<p>Yeni proje yok.</p>'}
      ${doubt.length ? `<details><summary>Proje olduğu anlaşılmayan ${doubt.length} klasör</summary><div class="prj-take-list">${doubt.map((p, i) => `<label title="${esc(p.folder)}"><input type="checkbox" data-doubt="${i}"><b>${p.year}</b><span>${esc(p.name)}</span></label>`).join('')}</div></details>` : ''}
      ${old.length ? `<p>${old.length} proje zaten listede; rapor adları yenilenecek.</p>` : ''}
      <p class="hint">Yalnız proje ve rapor adları alınır. Klasörlerdeki dosyalar kopyalanmaz, değiştirilmez.</p>`;
    const folders = await modal({
      title: `${sure.length + old.length} proje bulundu`,
      body,
      buttons: [
        { label: 'Vazgeç', value: null },
        {
          label: sure.length ? 'Listeye al' : 'Tamam',
          primary: true,
          value: () => {
            const on = (name) => new Set([...body.querySelectorAll(`[data-${name}]:checked`)].map((x) => Number(x.dataset[name])));
            const [ys, ds] = [on('year'), on('doubt')];
            return [...old, ...sure.filter((p) => ys.has(p.year)), ...doubt.filter((_p, i) => ds.has(i))].map((p) => p.folder);
          },
        },
      ],
    });
    if (!folders?.length) return;
    const done = await api.projects.take(folders);
    if (!done.ok) return toast(done.error, { error: true });
    if (done.added.length) {
      setFilter('all');
      customer = '';
      setYear(null);
      query = search.value = '';
    }
    drawList();
    const parts = [done.added.length && `${done.added.length} proje listeye alındı`, done.updated && `${done.updated} projenin raporları yenilendi`, done.linked && `${done.linked} proje faturasıyla eşleşti`].filter(Boolean);
    toast(parts.join(' · '), { timeout: 9000, ...(done.added.length && { action: { label: 'Geri al', run: () => A.run({ type: 'project/remove', ids: done.added }) } }) });
  }

  function reportAdded(r, where = sectionOf(tab).path.join(' › ')) {
    if (!r.ok) return toast(r.error, { error: true });
    if (r.added.length) toast(`${r.added.length} dosya ${where} klasörüne kopyalandı.`);
    if (r.failed.length) toast(`Eklenemedi: ${r.failed.map((f) => `${f.name} (${f.error})`).join(', ')}`, { error: true, timeout: 9000 });
    rescan();
  }

  // The test's box of files an element is in: { section, testId, group }, or null.
  function placeOf(target) {
    const group = target?.closest?.('[data-group]')?.dataset.group;
    const testId = target?.closest?.('[data-test]')?.dataset.test;
    return group && testId && el.contains(target) ? { section: groupOf(group).section, testId, group } : null;
  }
  const placeText = ({ testId, group }) => `${project(openId).tests.find((t) => t.id === testId).name} › ${groupOf(group).label}`;

  // Files dropped on the window go to the open tab, and on Data and Foto into
  // the test's box under the pointer.
  async function dropFiles(files, target) {
    dragOver(null);
    if (!openId || !api.projects) return toast('Dosya eklemek için önce bir proje aç.');
    if (tab === EQUIPMENT) return toast('Cihazlar listeden işaretlenerek seçilir.');
    if (tab === 'form') {
      const form = el.contains(target) && target.closest?.('[data-form]')?.dataset.form;
      if (form) return addToForm(project(openId), form, files);
    }
    const place = PER_TEST.includes(tab) ? placeOf(target) : null;
    if (PER_TEST.includes(tab) && project(openId).tests.length && !place) return toast('Dosyaları bir testin bölümü üzerine bırak (ör. “Test öncesi”).');
    reportAdded(await api.projects.addFiles(openId, place ?? { section: tab }, files), place ? placeText(place) : undefined);
  }

  function dragOver(target) {
    const box = placeOf(target) && target.closest('[data-group]');
    for (const x of el.querySelectorAll('.prj-group.over')) if (x !== box) x.classList.remove('over');
    if (box) box.classList.add('over');
  }

  async function open(id, at = {}, name) {
    const r = await api.projects?.open(id, at, name);
    if (r && !r.ok) toast(r.error, { error: true });
  }

  async function relocate(p) {
    const folder = await api.projects?.pickDir(p.folder);
    if (!folder) return;
    await A.run({ type: 'project/update', id: p.id, patch: { folder } });
    scan([p.id]);
  }

  async function editNotes(p) {
    const body = document.createElement('div');
    body.className = 'feedback';
    body.innerHTML = `<textarea rows="7" autofocus placeholder="Bu proje hakkında açıklama…" aria-label="Açıklama">${esc(p.notes)}</textarea>`;
    const notes = await modal({
      title: 'Açıklama',
      body,
      buttons: [
        { label: 'Vazgeç', value: null },
        { label: 'Kaydet', primary: true, value: () => body.querySelector('textarea').value },
      ],
    });
    if (notes != null) A.run({ type: 'project/update', id: p.id, patch: { notes } });
  }

  function projectMenu(p) {
    return [
      ...(invoiceIdOf(p) ? [{ label: 'Yeni testleri faturaya ekle', icon: 'plus', action: () => toInvoice(p) }] : []),
      { label: p.notes ? 'Açıklamayı düzenle' : 'Açıklama ekle', icon: 'notes', action: () => editNotes(p) },
      { label: 'Klasörü aç', icon: 'folder', action: () => open(p.id) },
      { label: 'Klasör yerini değiştir', icon: 'external', action: () => relocate(p) },
      'sep',
      {
        label: 'Listeden kaldır',
        icon: 'x',
        danger: true,
        action: async () => {
          const ok = await confirmModal({ title: 'Proje listeden kaldırılsın mı?', message: `“${p.name}” Xloer’den kaldırılır. Bilgisayarındaki klasörü ve dosyaları silinmez.`, okLabel: 'Listeden kaldır', danger: true });
          if (!ok) return;
          if (openId === p.id) onOpen(null);
          A.run({ type: 'project/remove', id: p.id });
        },
      },
    ];
  }

  el.addEventListener('click', async (e) => {
    const d = (name) => e.target.closest(`[data-${name}]`)?.dataset[name];
    if (d('filter')) {
      setFilter(d('filter'));
      return drawList();
    }
    if (d('screen')) {
      setScreen(d('screen'));
      return drawList();
    }
    if (d('look')) {
      setLook(d('look'));
      return drawList();
    }
    const card = e.target.closest('.prj-card, .prj-row[data-id]');
    const p = project(card?.dataset.id ?? openId);
    if (d('tab')) {
      tab = d('tab');
      return draw();
    }
    if (d('kind')) return makeReport(p, d('kind'));
    const place = placeOf(e.target);
    const t = p?.tests.find((x) => x.id === d('test'));
    const act = d('p');
    if (d('file') && (!act || act === 'open-file')) {
      if (e.target.matches('input')) return;
      return open(p.id, place ?? { section: tab }, d('file'));
    }
    const by = act?.endsWith('-up') ? -1 : 1;
    switch (act) {
      case 'new':
        return newProject();
      case 'find':
        return takeOver();
      case 'reports':
        return showReports(p, e.target.closest('[data-p]'));
      case 'back':
        return onOpen(null);
      case 'menu':
        return menuAt(e.target.closest('[data-p]'), projectMenu(p));
      case 'status':
        return menuAt(e.target.closest('[data-p]'), statusItems(p));
      case 'notes':
        return editNotes(p);
      case 'settings':
        return onSettings();
      case 'folder':
        return open(p.id);
      case 'section':
        return open(p.id, { section: tab });
      case 'relocate':
        return relocate(p);
      case 'invoice':
        return invoiceIdOf(p) ? onInvoice(p.invoiceId) : toInvoice(p);
      case 'send':
        return send(p);
      case 'pdf':
        return makePdf(p, d('doc'));
      case 'form-scan':
        return shootForm(p, d('form'));
      case 'form-add':
        return pickForForm(p, d('form'));
      case 'add':
        return api.projects && reportAdded(await api.projects.pickFiles(p.id, { section: tab }));
      case 'group-add':
        return reportAdded(await api.projects.pickFiles(p.id, place), placeText(place));
      case 'group-folder':
        return open(p.id, place);
      case 'file-up':
      case 'file-down': {
        const names = inOrder(testFiles(p.id, t.id, place.group), t.order[place.group]).filter(isPicture).map((f) => f.name);
        return A.run({ type: 'project/update-test', id: p.id, testId: t.id, patch: { order: { ...t.order, [place.group]: moved(names, d('file'), by) } } });
      }
      case 'test-new':
        return editTest(p);
      case 'test-edit':
        return editTest(p, t);
      case 'test-up':
      case 'test-down':
        return A.run({ type: 'project/move-test', id: p.id, testId: t.id, by });
      case 'test-remove':
        return removeTest(p, t);
      case 'all-instruments':
        return onInstruments();
      case 'ins-up':
      case 'ins-down':
        return A.run({ type: 'project/update', id: p.id, patch: { instruments: moved(p.instruments, d('ins'), by) } });
      case 'ins-out':
        return A.run({ type: 'project/update', id: p.id, patch: { instruments: p.instruments.filter((x) => x !== d('ins')) } });
    }
    if (card) onOpen(p.id);
  });

  // What is added to a picture's caption in the report.
  el.addEventListener('change', (e) => {
    if (e.target.id === 'prj-year') {
      setYear(Number(e.target.value) || null);
      return drawList();
    }
    if (e.target.id === 'prj-customer') {
      customer = e.target.value;
      return drawList();
    }
    if (e.target.dataset.customer) {
      const name = e.target.value.trim();
      const read = projectCustomer({ name: project(openId).name }, knownCustomers(state));
      return A.run({ type: 'project/update', id: openId, patch: { customer: name === read ? '' : name } });
    }
    const pick = e.target.dataset.pick;
    if (pick) {
      const rest = project(openId).instruments.filter((x) => x !== pick);
      return A.run({ type: 'project/update', id: openId, patch: { instruments: e.target.checked ? [...rest, pick] : rest } });
    }
    const cap = e.target.dataset.cap;
    if (!cap) return;
    const [testId, group, ...rest] = cap.split('|');
    const t = project(openId)?.tests.find((x) => x.id === testId);
    if (t) A.run({ type: 'project/update-test', id: openId, testId, patch: { captions: { ...t.captions, [group]: { ...t.captions[group], [rest.join('|')]: e.target.value } } } });
  });

  el.addEventListener('input', (e) => {
    if (!e.target.matches('.ins-find')) return;
    deviceQuery = e.target.value;
    findDevices();
  });

  search.addEventListener('input', () => {
    query = search.value;
    drawList();
  });

  return {
    render,
    hide: () => (shown = false),
    newProject,
    // Ctrl+N
    addNew: newProject,
    dropFiles,
    dragOver,
    // Esc: from a project back to the list.
    back: () => openId && onOpen(null),
    focusFilter() {
      if (openId) onOpen(null);
      search.focus();
      search.select();
    },
    // null: the tests' own boxes show where to drop.
    dropLabel: () => (openId && PER_TEST.includes(tab) && project(openId).tests.length ? null : openId && tab !== EQUIPMENT ? { title: `${sectionOf(tab).label} dosyalarını bırak`, text: 'Dosyalar projenin klasörüne kopyalanır; asılları yerinde kalır.' } : { title: 'Önce bir proje aç', text: 'Dosyalar açık projenin seçili sekmesine eklenir.' }),
  };
}
