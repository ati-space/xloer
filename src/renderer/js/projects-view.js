// "Projeler": one card per project, and inside a project one tab per folder
// (teklif, fikstür, data, foto, rapor) and one for its equipment. Files are
// copied into the project's own folder on the computer; what is shown here is
// read from that folder. Data and photos are kept per test, and with the
// report's details they fill in the draft report (src/main/report.js).
// A project with several test groups can be divided into sub-projects ("alt
// proje"): each is a project of its own in the state, shown inside the main one.

import { api } from './api.js';
import { icon } from './icons.js';
import * as A from './actions.js';
import { confirmModal, esc, formatDateTime, menuAt, modal, toast } from './ui.js';
import { fold } from '../../shared/search.js';
import { DRAFT_MARK, FORMS, folderSafe, isJoined, PROJECT_SECTIONS, PROJECT_STATUSES, REPORT_KINDS, TEST_GROUPS, doneFormOf, formOf, groupOf, isPrepared, placeForYear, isReportFile, projectYear, reportLang, sectionOf, sectionsOf, siblingYear } from '../../shared/projects.js';
import { byCategory, calState, dayText, instrumentName, parseDay } from '../../shared/instruments.js';
import { todayStr } from '../../shared/store.js';
import { forReport, invoiceRows, knownCustomers, projectCustomer, reportInfo, titleFacts } from '../../shared/project-facts.js';
import { customerKey } from '../../shared/customers.js';
import { MF_FIELDS, factsFrom } from '../../shared/mfiles.js';
import { DEVICES, FOLLOW_UP, checklistsFor, onceName, paramsText } from '../../shared/test-forms.js';
import { RISK, riskJob, riskKnown, riskProgress, riskReuse } from '../../shared/risk-form.js';
import { riskDialog } from './risk-dialog.js';
import { isImageFile, scanDialog } from './scan-dialog.js';
import { phoneDialog } from './phone-dialog.js';
import { createProjectsDash } from './projects-dash.js';
import { MARKS, parseTrackWorkbook } from '../../shared/track-list.js';
import { readWorkbook } from '../../shared/xlsx.js';
import { inflateRaw } from './inflate.js';
import { testKinds } from '../../shared/project-stats.js';
import { durationPicks, fieldsOf, shockTotal } from '../../shared/test-values.js';
import { calChip, instrumentText, sortedInstruments } from './instruments-view.js';

// Which projects to show, and how.
const PROJECT_FILTERS = [{ id: 'all', label: 'Tümü', test: () => true }, ...PROJECT_STATUSES.map((s) => ({ id: s.id, label: s.group, test: (p) => p.status === s.id }))];
const FILTER_KEY = 'xloer-project-filter';
const YEAR_KEY = 'xloer-project-year';
const LOOK_KEY = 'xloer-project-look';
const SCREEN_KEY = 'xloer-project-screen';
const WAY_KEY = 'xloer-project-way';
const ROOT_KEY = 'xloer-project-root';
const LOOKS = [{ id: 'cards', label: 'Kart görünümü', icon: 'grid' }, { id: 'rows', label: 'Liste görünümü', icon: 'list' }];
const statusOf = (p) => PROJECT_STATUSES.find((s) => s.id === p.status);
const EQUIPMENT = 'cihazlar';
const TABS = PROJECT_SECTIONS.flatMap((s) => (s.key === 'once' ? [{ key: EQUIPMENT, label: 'Cihazlar' }, s] : [s]));
// First tab of a project with sub-projects: how far each of them is.
const OVERVIEW = 'genel';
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
  // 'list', 'track' for the Takip, or 'dash' for the Pano.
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
    if (['track', 'dash'].includes(localStorage.getItem(SCREEN_KEY))) screen = localStorage.getItem(SCREEN_KEY);
  } catch {}
  // On the Takip: only finished ones that still lack something.
  let onlyLacking = false;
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
  // Sub-projects left out of the joint report.
  const leftOut = new Set();

  el.innerHTML = `
    <div class="prj-list">
      <header class="inv-head">
        <div class="hd-title"><h1 class="list-title"><span class="name">Projeler</span></h1></div>
        <div class="seg inv-tabs" role="radiogroup" aria-label="Ekran" id="prj-screen"><button type="button" role="radio" data-screen="list">Liste</button><button type="button" role="radio" data-screen="track">Takip</button><button type="button" role="radio" data-screen="dash">Pano</button></div>
        <div class="seg prj-look" role="radiogroup" aria-label="Görünüm" id="prj-look">${LOOKS.map((l) => `<button type="button" role="radio" data-look="${l.id}" title="${l.label}" aria-label="${l.label}">${icon(l.icon, 16)}</button>`).join('')}</div>
        <button type="button" class="btn primary hd-new" data-p="new">+ Yeni proje</button>
      </header>
      <div class="inv-tools">
        <label class="search-box">${icon('search')}<input id="prj-filter" type="search" placeholder="Proje ara" title="Proje adı, müşteri veya açıklama" spellcheck="false" autocomplete="off" aria-label="Proje ara"></label>
        <label class="inv-order" title="Gösterilecek yıl"><span>Yıl</span><select id="prj-year"></select></label>
        <label class="inv-order"><span>Müşteri</span><select id="prj-customer"></select></label>
        <div class="seg" role="radiogroup" aria-label="Durum" id="prj-status"></div>
        <label class="prj-lacking"><input type="checkbox" id="prj-lacking"><span></span></label>
        <span class="flex"></span>
        <button type="button" class="link-btn inv-xlsx prj-track-only" data-p="track-excel" title="Excel’de tuttuğun iş takip listesini al">${icon('download', 14)}Excel’den al</button>
        <button type="button" class="link-btn inv-xlsx" data-p="find" title="Bilgisayardaki proje klasörlerini listeye al">${icon('folder', 14)}Klasörden al</button>
      </div>
      <div class="inv-body scroll"><div class="prj-grid" id="prj-grid"></div><p class="empty" id="prj-empty" hidden></p></div>
      <div class="dash prj-dash" id="prj-dash"></div>
      <input type="file" id="prj-track-file" accept=".xlsx,.xlsm" hidden>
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
  // Read once per state: there can be many hundreds of projects.
  let readFrom = null;
  let customers = new Map();
  let known = [];
  let parts = new Map();
  function read() {
    if (readFrom === state) return;
    readFrom = state;
    known = knownCustomers(state);
    customers = new Map();
    parts = Map.groupBy(state.projects.filter((p) => p.parent), (p) => p.parent);
  }
  const partsOf = (p) => (read(), parts.get(p.id) ?? []);
  const topOf = (p) => (p.parent && project(p.parent)) || p;
  // The main project and its sub-projects.
  const family = (p) => [topOf(p), ...partsOf(topOf(p))];
  // One taken over from the computer and finished shows what was taken: its
  // offers and reports. Taken up again, it has all its sections.
  const isOld = (p) => p.archived && !p.parent && !partsOf(p).length;
  const TAKEN = { teklif: 'offers', rapor: 'reports' };
  // The files taken that are not in the section's own folder.
  const takenFiles = (p, key) => {
    if (!isOld(p) || !TAKEN[key]) return [];
    const here = new Set((scans.get(p.id)?.sections[key] ?? []).map((f) => fold([...sectionOf(key).path, f.name].join('\\'))));
    return p[TAKEN[key]].filter((f) => !here.has(fold(f.replace(/\//g, '\\'))));
  };
  const tabsOf = (p) => (isOld(p) ? TABS.filter((x) => TAKEN[x.key]) : p.parent ? TABS.filter((x) => x.key === EQUIPMENT || sectionsOf(p).some((s) => s.key === x.key)) : partsOf(p).length ? [{ key: OVERVIEW, label: 'Genel' }, ...TABS] : TABS);
  function customerOf(p) {
    if (p.parent) return customerOf(topOf(p));
    read();
    if (!customers.has(p.id)) customers.set(p.id, projectCustomer(p, known));
    return customers.get(p.id);
  }
  // Of the year and customer chosen above the list.
  const matches = (p) => (!year || projectYear(p) === year) && (!customer || customerKey(customerOf(p)) === customer);
  // One taken over from the computer keeps its reports' names; others are read.
  const ownReports = (p) => (p.archived ? p.reports : (scans.get(p.id)?.sections.rapor ?? []).filter((f) => !f.dir && isReportFile(f.name) && !f.name.includes(DRAFT_MARK)).map((f) => f.name));
  // Its sub-projects' too: [{ of, file }].
  const reportsOf = (p) => [p, ...partsOf(p)].flatMap((of) => ownReports(of).map((file) => ({ of, file })));
  const testFiles = (id, testId, group) => scans.get(id)?.tests[testId]?.[group] ?? [];
  function count(id, key) {
    if (key === OVERVIEW) return partsOf(project(id)).length;
    if (key === EQUIPMENT) return project(id).instruments.length;
    const own = PER_TEST.includes(key) ? project(id).tests.flatMap((t) => TEST_GROUPS.filter((g) => g.section === key).flatMap((g) => testFiles(id, t.id, g.key))) : [];
    return (scans.get(id)?.sections[key].length ?? 0) + own.length + takenFiles(project(id), key).length;
  }
  // A draft made by Xloer is not yet the project's report.
  const hasFiles = (id, key) => (project(id).cleared && PER_TEST.includes(key)) || (key === 'form' ? !!scans.get(id)?.sections.form.some((f) => !isPrepared(f.name) && formOf(f.name)?.key !== 'cihaz') : key === 'rapor' ? !!scans.get(id)?.sections.rapor.some((f) => !f.name.includes(DRAFT_MARK)) : count(id, key) > 0);
  const over = (p) => p.status === 'done' || p.status === 'cancelled';
  // The main project's own tab among its sub-projects': as named, else its code.
  const labelOf = (p) => p.label || titleFacts(p.name).code || p.name;
  // Where it has been put, and when: { server, mfiles: its report, forms: its forms }.
  function sentOf(p) {
    const own = partsOf(p).filter((x) => x.status !== 'cancelled');
    const at = (k) => p.sent[k] ?? (own.length && own.every((x) => x.sent[k]) ? { at: Math.max(...own.map((x) => x.sent[k].at)) } : null);
    return { mfiles: at('mfiles'), forms: at('forms'), scan: at('scan'), server: topOf(p).sent.server ?? null };
  }
  function sentChips(p) {
    const s = sentOf(p);
    const chip = (at, text) => (at ? `<span class="prj-chip sent" title="${esc(`${at.hand ? 'Elle işaretlendi · ' : ''}${formatDateTime(at.at)}`)}">${icon('completed', 12)}${text}</span>` : '');
    return (s.scan && !s.forms ? chip(s.scan, 'Evraklar tarandı') : '') + (s.mfiles && s.forms ? chip(s.mfiles, 'M-Files’a yüklendi') : chip(s.mfiles, s.mfiles?.hand ? 'M-Files’a yüklendi' : 'Rapor M-Files’ta') + chip(s.forms, 'Formlar M-Files’ta')) + chip(s.server, 'Sunucuya yüklendi');
  }
  // Where each mark of the follow-up list stands. Forms sent to M-Files were
  // scanned before that.
  const markOf = (p, key) => sentOf(p)[key] ?? (key === 'scan' ? sentOf(p).forms : null);
  const allSent = (p) => MARKS.every((m) => markOf(p, m.key));
  const isLacking = (p) => p.status === 'done' && !allSent(p);
  // Something in every section; with sub-projects, they are finished and only
  // what they share is looked for in the project itself.
  function isFull(p) {
    const own = partsOf(p);
    if (!own.length) return sectionsOf(p).every((s) => s.optional || hasFiles(p.id, s.key));
    return ['teklif', 'fikstur'].every((k) => hasFiles(p.id, k)) && own.every(over) && own.some((x) => x.status === 'done');
  }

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

  // A full project is finished and closes by itself, unless it was reopened by
  // hand after that.
  async function closeFinished(id) {
    const p = project(id);
    if (!p || p.status !== 'active' || p.keepOpen || !isFull(p) || closing.has(id)) return;
    closing.add(id);
    await setStatus(p, 'done');
    closing.delete(id);
    if (p.parent) closeFinished(p.parent);
    toast(`“${p.name}” tamamlandı: ${partsOf(p).length ? 'alt projeleri bitti' : 'bütün bölümlerinde dosya var'}.`, { action: { label: 'Geri al', run: () => setStatus(p, 'active') }, timeout: 8000 });
  }

  const setStatus = (p, status) => A.run({ type: 'project/update', id: p.id, patch: { status, keepOpen: status === 'active' && isFull(p) } });
  const statusItems = (p) => PROJECT_STATUSES.map((s) => ({ label: s.label, icon: s.icon, checked: p.status === s.id, action: () => p.status === s.id || setStatus(p, s.id) }));
  const rescan = () => scan(openId ? family(project(openId)).map((p) => p.id) : state.projects.filter((p) => !p.archived).map((p) => p.id));

  // Files may have been added or removed in Explorer meanwhile.
  addEventListener('focus', () => shown && rescan());

  // ---------------------------------------------------------------- drawing

  function statusChip(p, more = '') {
    const missing = p.folder && scans.get(p.id)?.exists === false ? `<span class="prj-chip warn">${icon('alert', 12)}Klasör yok</span>` : '';
    return `<span class="prj-chips"><button type="button" class="prj-chip st-${p.status}" data-p="status" title="Durumu değiştir">${statusOf(p).label}${icon('chevron', 12)}</button>${more}${missing}</span>`;
  }

  function reportChip(p) {
    const n = reportsOf(p).length;
    return n ? `<button type="button" class="prj-chip reports" data-p="reports" title="Raporu aç">${icon('notes', 12)}${n} rapor</button>` : '';
  }
  function partsChip(p) {
    const own = partsOf(p);
    return own.length ? `<span class="prj-chip" title="${esc(own.map((x) => `${x.name}: ${statusOf(x).label}`).join('\n'))}">${icon('folder', 12)}${own.length} alt proje${own.some(over) ? ` · ${own.filter(over).length} bitti` : ''}</span>` : '';
  }
  // The day it was made, unless its folder was copied here in another year.
  const madeText = (p) => (p.year && new Date(p.createdAt).getFullYear() !== p.year ? String(p.year) : formatDateTime(p.createdAt));

  async function openReport(p, file) {
    const r = p.archived ? await api.projects.openReport(p.id, file) : await api.projects.open(p.id, { section: 'rapor' }, file);
    if (!r.ok) toast(r.error, { error: true });
  }
  function showReports(p, at) {
    const files = reportsOf(p);
    if (files.length === 1) return openReport(files[0].of, files[0].file);
    menuAt(at, [
      ...files.slice(0, 12).map((f) => ({ label: `${f.of.parent ? `${f.of.name}: ` : ''}${f.file.split(/[\\/]/).pop()}`, icon: 'notes', action: () => openReport(f.of, f.file) })),
      ...(files.length > 12 ? ['sep', { label: `Hepsi (${files.length})`, icon: 'folder', action: () => ((tab = 'rapor'), onOpen(p.id)) }] : []),
    ]);
  }

  function cardHtml(p) {
    return `<article class="prj-card${allSent(p) ? ' all-sent' : ''}" data-id="${esc(p.id)}">
      <header>
        <button type="button" class="prj-name" data-p="open" title="${esc(p.name)}">${esc(p.name)}</button>
        <button type="button" class="icon-btn small" data-p="menu" title="Diğer">${icon('more')}</button>
      </header>
      <span class="prj-customer">${esc(customerOf(p) || 'Müşteri yok')}</span>
      ${statusChip(p, sentChips(p) + partsChip(p) + reportChip(p) + (p.notes ? `<button type="button" class="prj-chip note" data-p="notes" title="${esc(p.notes)}">${icon('notes', 12)}Açıklama var</button>` : ''))}
      ${p.notes ? `<p class="prj-note" title="${esc(p.notes)}">${esc(p.notes)}</p>` : ''}
      <span class="prj-date">${icon('calendar', 13)}${esc(madeText(p))}</span>
    </article>`;
  }

  function rowHtml(p) {
    return `<div class="prj-row${allSent(p) ? ' all-sent' : ''}" role="row" data-id="${esc(p.id)}">
      <span role="cell"><button type="button" class="prj-name" data-p="open" title="${esc(p.name)}">${esc(p.name)}</button>${partsOf(p).length ? `<small class="prj-row-parts">${esc(partsOf(p).map((x) => x.name).join(' · '))}</small>` : ''}</span>
      <span role="cell" class="prj-customer">${esc(customerOf(p) || 'Müşteri yok')}</span>
      <span role="cell">${statusChip(p, sentChips(p))}</span>
      <span role="cell">${reportChip(p)}</span>
      <span role="cell">${p.notes ? `<button type="button" class="prj-row-note" data-p="notes" title="${esc(p.notes)}">${icon('notes', 14)}<span>${esc(p.notes)}</span></button>` : ''}</span>
      <span role="cell" class="prj-date">${esc(madeText(p))}</span>
      <span role="cell"><button type="button" class="icon-btn small" data-p="menu" title="Diğer">${icon('more')}</button></span>
    </div>`;
  }
  const ROWS_HEAD = `<div class="prj-row head" role="row">${['Proje', 'Müşteri', 'Durum', 'Rapor', 'Açıklama', 'Açılış', ''].map((x) => `<span role="columnheader">${x}</span>`).join('')}</div>`;
  // As in the list once kept in Excel: a row each, ticked with a click.
  function trackHtml(p) {
    const cell = ({ key, label }) => {
      const at = markOf(p, key);
      // Said by its sub-projects or forms, not here.
      const own = p.sent[key];
      const text = at ? `${icon('completed', 15)}Evet` : p.status === 'done' ? 'Eksik' : 'Hayır';
      const why = at ? `${label}: ${at.hand ? 'elle işaretlendi' : 'yüklendi'} · ${formatDateTime(at.at)}` : `${label}: yapıldı olarak işaretle`;
      return `<span role="cell"><button type="button" class="prj-mark${at ? ' on' : p.status === 'done' ? ' lack' : ''}" data-mark="${key}" aria-pressed="${!!at}" aria-label="${esc(label)}" title="${esc(why)}"${at && !own ? ' disabled' : ''}>${text}</button></span>`;
    };
    return `<div class="prj-row track${allSent(p) ? ' all-sent' : ''}" role="row" data-id="${esc(p.id)}">
      <span role="cell"><button type="button" class="prj-name" data-p="open" title="${esc(p.name)}">${esc(p.name)}</button></span>
      <span role="cell"><button type="button" class="prj-chip st-${p.status}" data-p="status" title="Durumu değiştir">${statusOf(p).label}${icon('chevron', 12)}</button></span>
      ${MARKS.map(cell).join('')}
      <span role="cell"><button type="button" class="prj-row-note${p.notes ? '' : ' none'}" data-p="notes" title="${esc(p.notes || 'Açıklama ekle')}"><span>${esc(p.notes || 'Açıklama ekle')}</span></button></span>
      <span role="cell"><button type="button" class="icon-btn small" data-p="menu" title="Diğer">${icon('more')}</button></span>
    </div>`;
  }
  const TRACK_HEAD = `<div class="prj-row track head" role="row">${['Proje', 'Durum', ...MARKS.map((m) => m.label), 'Açıklama', ''].map((x) => `<span role="columnheader">${x}</span>`).join('')}</div>`;
  const listHtml = (list) => (screen === 'track' ? `<div class="prj-rows" role="table" aria-label="İş takibi">${TRACK_HEAD}${list.map(trackHtml).join('')}</div>` : look === 'rows' ? `<div class="prj-rows" role="table" aria-label="Projeler">${ROWS_HEAD}${list.map(rowHtml).join('')}</div>` : list.map(cardHtml).join(''));

  function drawList() {
    const mains = state.projects.filter((p) => !p.parent);
    const words = fold(query).split(/\s+/).filter(Boolean);
    const { test } = PROJECT_FILTERS.find((f) => f.id === filter);
    const years = [...new Set([...mains.map(projectYear), new Date().getFullYear(), ...(year ? [year] : [])])].sort((a, b) => b - a);
    $('#prj-year').innerHTML = `<option value="">Tüm yıllar</option>${years.map((y) => `<option value="${y}"${y === year ? ' selected' : ''}>${y}</option>`).join('')}`;
    const names = new Map();
    for (const p of mains) if (customerOf(p) && !names.has(customerKey(customerOf(p)))) names.set(customerKey(customerOf(p)), customerOf(p));
    $('#prj-customer').innerHTML = `<option value="">Tüm müşteriler</option>${[...names].sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([k, n]) => `<option value="${esc(k)}"${k === customer ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;
    const said = (p) => {
      const hay = fold(`${p.name} ${customerOf(p)} ${p.notes} ${[...p.reports, ...p.offers].join(' ')} ${partsOf(p).map((x) => `${x.name} ${x.notes}`).join(' ')}`);
      return words.every((w) => hay.includes(w));
    };
    const asked = mains.filter(said);
    const found = asked.filter(matches);
    const lacking = found.filter(test).filter(isLacking).length;
    const list = found.filter(test).filter((p) => screen !== 'track' || !onlyLacking || isLacking(p)).sort((a, b) => b.createdAt - a.createdAt || b.name.localeCompare(a.name, 'tr', { numeric: true }));
    $('#prj-status').innerHTML = PROJECT_FILTERS.map((f) => `<button type="button" role="radio" aria-checked="${f.id === filter}" data-filter="${f.id}">${f.label} <span class="muted small">${found.filter(f.test).length}</span></button>`).join('');
    for (const b of $('#prj-screen').children) b.setAttribute('aria-checked', String(b.dataset.screen === screen));
    el.classList.toggle('dash-on', screen === 'dash');
    el.classList.toggle('track-on', screen === 'track');
    $('#prj-lacking').checked = onlyLacking;
    $('.prj-lacking span').textContent = `Bitti ama eksiği var (${lacking})`;
    if (screen === 'dash') {
      const items = asked.filter(test).map((p) => {
        const inv = state.invoices.find((i) => i.id === p.invoiceId);
        return { project: p, customer: customerOf(p), reports: reportsOf(p).length, kinds: testKinds([p.name, ...partsOf(p).map((x) => x.name), ...[p, ...partsOf(p)].flatMap((x) => x.tests).map((t) => t.name), ...(inv?.rows ?? []).map((r) => r.test)]) };
      });
      return dash.render({ items, year, customer, yearOf: projectYear, empty: state.projects.length ? 'Bu süzgece uyan proje yok.' : 'Henüz proje yok. “Klasörden al” ile bilgisayarındaki projeleri listeye ekle; pano kendiliğinden dolar.' });
    }
    const shownYears = [...new Set(list.map(projectYear))].sort((a, b) => b - a);
    for (const b of $('#prj-look').children) b.setAttribute('aria-checked', String(b.dataset.look === look));
    $('#prj-grid').classList.toggle('rows', look === 'rows' || screen === 'track');
    $('#prj-grid').innerHTML = shownYears
      .map((y) => [y, list.filter((p) => projectYear(p) === y)])
      .map(([y, own]) => `<h2 class="prj-year">${y}<span>${own.length} proje</span></h2>${listHtml(own)}`)
      .join('');
    const empty = $('#prj-empty');
    empty.hidden = list.length > 0;
    empty.textContent = screen === 'track' && !state.projects.length ? 'Henüz proje yok. “Excel’den al” ile iş takip listeni al.' : screen === 'track' && onlyLacking && found.length ? 'Biten işlerde eksik yok.' : state.projects.length ? (query ? 'Bu aramaya uyan proje yok.' : customer ? 'Bu müşterinin burada projesi yok.' : `${year ? `${year} yılında bu` : 'Bu'} durumda proje yok.`) : 'Henüz proje yok. “+ Yeni proje” ile ilkini aç ya da “Klasörden al” ile bilgisayarındaki projeleri listeye ekle.';
  }

  // The main project's sub-projects: how far each one is, side by side.
  function overviewHtml(p) {
    const cell = (x, key, text, on) => `<span role="cell"><button type="button" class="prj-cell${on ? ' on' : ''}" data-part="${esc(x.id)}" data-go="${key}">${text}</button></span>`;
    const row = (x) => {
      const n = (key) => count(x.id, key);
      const forms = new Set((scans.get(x.id)?.sections.form ?? []).map((f) => doneFormOf(f.name)?.key).filter(Boolean)).size;
      const drafts = scans.get(x.id)?.sections.rapor.length ?? 0;
      const reported = ownReports(x).length;
      return `<div class="prj-part-row" role="row" data-part-row="${esc(x.id)}">
        <span role="cell" class="prj-part-name"><button type="button" class="prj-name" data-part="${esc(x.id)}" title="${esc(x.name)}">${esc(x.name)}</button>${x.tests.length === 1 && x.tests[0].name === x.name ? '' : `<small>${esc(x.tests.map((t) => t.name).join(' · ') || 'Test başlığı yok')}</small>`}</span>
        ${cell(x, 'data', n('data') || '–', n('data'))}${cell(x, 'foto', n('foto') || '–', n('foto'))}${cell(x, EQUIPMENT, x.instruments.length || '–', x.instruments.length)}${cell(x, 'form', `${forms}/${FORMS.length}`, forms === FORMS.length)}${cell(x, 'rapor', reported ? 'Hazır' : drafts ? 'Taslak' : '–', reported)}
        <span role="cell"><button type="button" class="prj-chip st-${x.status}" data-p="status" title="Durumu değiştir">${statusOf(x).label}${icon('chevron', 12)}</button></span>
        <span role="cell"><button type="button" class="icon-btn small" data-p="menu" title="Diğer">${icon('more')}</button></span></div>`;
    };
    return `<section class="prj-files prj-overview">
      <header><h3>Alt projeler</h3><span class="flex"></span><button type="button" class="btn small" data-p="part-new">${icon('plus', 14)}Alt proje ekle</button></header>
      <div role="table" aria-label="Alt projeler"><div class="prj-part-row head" role="row">${['Alt proje', 'Data', 'Foto', 'Cihaz', 'Form', 'Rapor', 'Durum', ''].map((x) => `<span role="columnheader">${x}</span>`).join('')}</div>${partsOf(p).map(row).join('')}</div>
    </section>`;
  }

  // Which sub-project is open, above the tabs.
  function stripHtml(p) {
    const top = topOf(p);
    const own = partsOf(top);
    if (!own.length) return '';
    return `<nav class="prj-strip" aria-label="Alt projeler">${[top, ...own].map((x) => `<button type="button" class="prj-strip-item st-${x.status}" aria-current="${x === p}" data-part="${esc(x.id)}" title="${esc(x === top ? `${x.name}: ortak belgeler ve genel durum` : `${x.name} · ${statusOf(x).label}`)}">${x === top ? `${icon('folder', 14)}${esc(labelOf(x))}` : `<i></i>${esc(x.name)}`}</button>${x === p ? `<button type="button" class="icon-btn small" data-p="rename" title="Adını değiştir">${icon('edit', 14)}</button>` : ''}`).join('')}<button type="button" class="icon-btn small" data-p="part-new" title="Alt proje ekle">${icon('plus', 15)}</button></nav>`;
  }

  // The sub-projects that go into the main project's report.
  const joined = (p) => partsOf(p).filter((x) => x.status !== 'cancelled' && !leftOut.has(x.id));

  function reportHtml(p) {
    const own = partsOf(p).filter((x) => x.status !== 'cancelled');
    return `<section class="prj-report">
      <h3>${own.length ? 'Ortak rapor hazırla' : p.parent ? 'Bu alt projenin raporunu hazırla' : 'Rapor hazırla'}</h3>
      ${own.length ? `<div class="prj-join"><span>Rapora girecekler</span>${own.map((x) => `<label><input type="checkbox" data-join="${esc(x.id)}" ${leftOut.has(x.id) ? '' : 'checked'}>${esc(x.name)}</label>`).join('')}</div>` : ''}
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

  const isPicture = (f) => !f.dir && /\.(png|jpe?g|bmp|gif|webp|heic|tiff?)$/i.test(f.name);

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

  // What is set during the test: standard, duration and the [gaps] of its
  // procedure. Typed here, it fills the report.
  const valueFields = (t) => [
    { key: 'standard', label: 'Test standardı', value: t.standard, picks: [], wide: true },
    { key: 'duration', label: 'Test süresi', value: t.duration, picks: durationPicks },
    ...fieldsOf(t).map((f) => ({ ...f, key: `v:${f.key}` })),
  ];
  // Values typed before for the same thing come first.
  function usedValues() {
    const out = new Map();
    for (const p of [...state.projects].sort((a, b) => b.updatedAt - a.updatedAt)) {
      for (const t of p.tests) {
        for (const [k, v] of [['standard', t.standard], ['duration', t.duration], ...Object.entries(t.values).map(([k, v]) => [`v:${k}`, v])]) {
          if (!v) continue;
          if (!out.has(k)) out.set(k, new Set());
          if (out.get(k).size < 12) out.get(k).add(v);
        }
      }
    }
    return out;
  }

  function valuesHtml(t, used) {
    const fields = valueFields(t);
    const missing = fields.filter((f) => !f.value).length;
    const total = shockTotal(t);
    return `<div class="prj-values"><header><h4>Test değerleri</h4><span class="prj-chip${missing ? ' warn' : ''}">${missing ? `${missing} değer eksik` : 'Değerler tamam'}</span>${total ? `<span class="muted small">Toplam ${total} darbe</span>` : ''}${t.procedure ? '' : '<span class="muted small">Prosedür metni yok; “Test bilgileri”nden hazır metni getirince değer alanları çıkar.</span>'}</header>
      <div class="prj-value-list">${fields
        .map((f, n) => {
          const list = [...new Set([...(used.get(f.key) ?? []), ...f.picks])];
          const id = `pv-${t.id}-${n}`;
          return `<label class="${f.wide ? 'wide' : ''}${f.value ? '' : ' empty-value'}"><span>${esc(f.label)}</span><input class="input" type="text" data-val="${esc(`${t.id}|${f.key}`)}" value="${esc(f.value)}" list="${id}" spellcheck="false" autocomplete="off"><datalist id="${id}">${list.map((v) => `<option value="${esc(v)}">`).join('')}</datalist></label>`;
        })
        .join('')}</div></div>`;
  }

  function testsHtml(p, s) {
    const loose = scans.get(p.id)?.sections[s.key] ?? [];
    const used = s.key === 'data' ? usedValues() : null;
    return `<div class="prj-test-bar"><button type="button" class="btn" data-p="test-new">${icon('plus', 15)}Test başlığı ekle</button></div>
      ${p.tests
        .map(
          (t, n) => `<section class="prj-files prj-test" data-test="${esc(t.id)}">
        <header><span class="prj-no">${n + 1}</span><button type="button" class="prj-test-name" data-p="test-edit" title="Test bilgilerini düzenle"><b>${esc(t.name)}</b><small>${esc([t.standard, t.duration].filter(Boolean).join(' · ') || 'Standart ve süre girilmedi')}</small></button>
          <span class="prj-chip${t.result || t.resultEn ? '' : ' warn'}">${t.result || t.resultEn ? 'Sonuç yazıldı' : 'Sonuç yok'}</span>
          <button type="button" class="btn small" data-p="test-edit">${icon('edit', 14)}Test bilgileri</button>
          <span class="prj-moves">${moveButtons('test', n, p.tests.length)}<button type="button" class="icon-btn small" data-p="test-remove" title="Testi projeden kaldır">${icon('x', 14)}</button></span></header>
        ${used ? valuesHtml(t, used) : ''}
        <div class="prj-groups ${s.key}">${TEST_GROUPS.filter((g) => g.section === s.key).map((g) => groupHtml(p, t, g)).join('')}</div>
      </section>`,
        )
        .join('')}
      ${loose.length || !p.tests.length ? filesHtml(s, loose, p.tests.length ? 'Teste ayrılmamış dosyalar' : `${s.label} dosyaları`, p) : ''}`;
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
      <p class="hint wide">Köşeli parantezli yerler ([ivme] gibi) Data sekmesinde “Test değerleri” olarak doldurulur; boş kalanlar taslakta sarı görünür. {standart} ve {süre} yukarıdaki bilgilerle değişir. Sonucu yalnız sen belirlersin, kendiliğinden yazılmaz.</p>`;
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
    const all = scans.get(p.id)?.sections.form ?? [];
    const joined = all.filter((f) => isJoined(f.name));
    const files = all.filter((f) => !isJoined(f.name));
    const rest = files.filter((f) => !formOf(f.name));
    const add = `<button type="button" class="btn small" data-p="form-add">${icon('plus', 14)}Dosya ekle</button>`;
    const newer = joined.length && files.some((f) => f.at > joined[0].at + 2000);
    return `<section class="prj-files prj-forms">
      <header><h3>Doldurulmuş formlar</h3><span class="flex"></span><button type="button" class="btn small primary" data-p="forms-join" ${files.length ? '' : 'disabled'} title="Buradaki belgelerin hepsi sırayla tek PDF olur; M-Files’a bu yüklenir">${icon('notes', 14)}Tek PDF yap</button>${api.phone ? `<button type="button" class="link-btn" data-p="phone" title="Belge başlıklarını telefonda aç; karekodu bir kez okutmak yeter">Telefonu bağla</button>` : ''}<button type="button" class="link-btn" data-p="section">${icon('external', 14)}Klasörde göster</button></header>
      ${joined.map((f) => `<div class="prj-form-row prj-joined"><div class="prj-form-head done">${icon('completed', 16)}<b>Tek PDF hazır</b>${newer ? '<span class="prj-chip warn">Sonradan belge eklendi, yeniden yap</span>' : ''}<span class="flex"></span>${api.mfiles ? `<button type="button" class="btn small primary" data-p="mf-forms" data-doc="${esc(f.name)}">${icon('upload', 14)}M-Files’a yükle</button>` : ''}</div>${fileHtml(f)}</div>`).join('')}
      ${FORMS.map((f) => {
        const own = files.filter((x) => formOf(x.name) === f);
        const done = own.some((x) => !isPrepared(x.name));
        const note = f.key !== 'cihaz' ? (own.length && !done ? 'Hazırlandı, doldurulup taranacak' : '') : p.instruments.length ? (own.length ? '' : 'Excel’i hazırlanacak') : 'Cihazlar sekmesinden seçince Excel’i kendiliğinden gelir';
        return `<div class="prj-form-row" data-form="${f.key}"><div class="prj-form-head${done ? ' done' : ''}">${icon(done ? 'completed' : 'notes', 16)}<b>${esc(f.label)}</b>${f.key === 'cihaz' && p.instruments.length ? `<span class="muted small">${p.instruments.length} cihaz</span>` : ''}${note ? `<span class="muted small">${note}</span>` : ''}<span class="flex"></span>
          ${f.key === 'cihaz' && p.instruments.length ? '<button type="button" class="btn small" data-p="devices-make" title="Seçili cihazlar ve güncel kalibrasyon tarihleriyle yeniden yazılır">Excel’i yenile</button>' : ''}<button type="button" class="btn small" data-p="form-scan">Resim çek</button>${add}</div>${own.map(fileHtml).join('')}</div>`;
      }).join('')}
      <div class="prj-form-row"><div class="prj-form-head">${icon('folder', 16)}<b>Diğer belgeler</b><span class="flex"></span><button type="button" class="btn small" data-p="add">${icon('plus', 14)}Dosya ekle</button></div>${rest.map(fileHtml).join('')}</div>
    </section>`;
  }

  // ---------------------------------------------------------------- before the test

  // The empty forms, loaded once for all projects; null: not read yet.
  let blanks = null;
  // The usual control text, and what the risk analysis asks for.
  let usualParams = '';
  let riskAsks = null;
  // What is ticked, by project, while Xloer is open: id -> { 'form|testId': bool }.
  const ticks = new Map();
  async function readBlanks() {
    const r = await api.projects.testForms();
    if (!r.ok) toast(r.error, { error: true });
    blanks = r.forms ?? [];
    usualParams = r.params ?? '';
    riskAsks = r.risk ?? null;
    if (shown && tab === 'once') draw();
  }
  const devicesOf = (p) => p.instruments.map((id) => state.instruments.find((i) => i.id === id)).filter(Boolean);
  // [{ key, form, testId, label, file, done, on, wanted }]
  function onceRows(p) {
    const files = scans.get(p.id)?.sections.once ?? [];
    const need = checklistsFor(p.tests, devicesOf(p));
    const own = ticks.get(p.id) ?? {};
    return blanks.filter((f) => f.id !== DEVICES.id).flatMap((f) => {
      const tests = f.id === FOLLOW_UP.id && p.tests.length ? p.tests : [null];
      return tests.map((t) => {
        const key = `${f.id}|${t?.id ?? ''}`;
        const file = files.find((x) => fold(x.name) === fold(`${onceName(f, t && folderSafe(t.name))}.xlsx`));
        const wanted = f.id === FOLLOW_UP.id || f.id === RISK.id || need.includes(f.id);
        return { key, form: f.id, testId: t?.id ?? null, label: t ? `${f.label} · ${t.name}` : f.label, file, wanted, on: own[key] ?? wanted };
      });
    });
  }
  // What a follow-up form says of its test: typed for this project, else the
  // test's own. Kept a moment later: a redraw at once would take the button
  // away that is being pressed.
  const ONCE_FIELDS = [['name', 'Test adı'], ['standard', 'Test standardı / prosedürü'], ['duration', 'Test süresi']];
  const onceTyped = new Map();
  let onceDue = null;
  function onceUsual(p, key, k) {
    const t = p.tests.find((x) => x.id === key.split('|')[1]);
    return k === 'params' ? paramsText(usualParams, t) : (t?.[k] ?? '');
  }
  const onceValue = (p, key, k) => onceTyped.get(p.id)?.[key]?.[k] ?? p.once[key]?.[k] ?? onceUsual(p, key, k);
  function typeOnce(id, key, k, value) {
    const all = onceTyped.get(id) ?? {};
    onceTyped.set(id, { ...all, [key]: { ...all[key], [k]: value } });
    clearTimeout(onceDue);
    onceDue = setTimeout(saveOnce, 400);
  }
  async function saveOnce() {
    clearTimeout(onceDue);
    for (const [id, all] of [...onceTyped]) {
      onceTyped.delete(id);
      const p = project(id);
      if (!p) continue;
      const once = { ...p.once };
      for (const [key, typed] of Object.entries(all)) once[key] = Object.fromEntries(Object.entries({ ...once[key], ...typed }).filter(([k, v]) => v !== onceUsual(p, key, k)));
      await A.run({ type: 'project/update', id, patch: { once } });
    }
  }
  const engineerNow = () => el.querySelector('[data-engineer]')?.value.trim() ?? state.settings.engineer;
  const riskFacts = (p) => riskKnown(riskAsks, riskJob(p, { code: titleFacts(topOf(p).name).code || topOf(p).name, engineer: engineerNow(), today: todayStr() }));
  const lastRisk = (p) =>
    state.projects.filter((x) => x.id !== p.id && Object.keys(riskReuse(riskAsks, x.risk)).length).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  async function fillRisk(p) {
    await saveOnce();
    p = project(p.id);
    const last = lastRisk(p);
    const risk = await riskDialog({ parts: riskAsks, known: riskFacts(p), saved: p.risk, earlier: last && { name: last.name, values: last.risk }, project: p.parent ? p.name : titleFacts(p.name).code || p.name });
    if (risk && (await A.run({ type: 'project/update', id: p.id, patch: { risk } }))) toast('Risk analizi kaydedildi; “Çıktıyı hazırla” ile yazdırılacak PDF’e girer.');
  }

  function onceHtml(p) {
    if (!blanks) {
      readBlanks();
      return '<section class="prj-files"><p class="empty">Formlar okunuyor…</p></section>';
    }
    const load = `<button type="button" class="btn small${blanks.length ? '' : ' primary'}" data-p="blanks" title="Takip formu, risk analizi, cihaz listesi ve kontrol listelerinin boş Excel’leri. Bir kez yüklenir, bütün projelerde kullanılır.">${icon('upload', 14)}Boş formları yükle</button>`;
    if (!blanks.some((f) => f.id !== DEVICES.id)) return `<section class="prj-files"><header><h3>Test öncesi belgeler</h3></header><p class="empty">Boş Excel formlarını bir kez yükle; sonra her projede buradan seçersin.<br><br>${load}</p></section>`;
    const rows = onceRows(p);
    const n = rows.filter((r) => r.on).length;
    const rest = (scans.get(p.id)?.sections.once ?? []).filter((f) => !rows.some((r) => r.file === f));
    const progress = riskAsks && riskProgress(riskAsks, { ...riskFacts(p), ...p.risk });
    const typing = (r) => `<div class="prj-form prj-once-form">${ONCE_FIELDS.map(([k, label]) => `<label><span class="field-label">${label}</span><input class="input" type="text" data-fill="${esc(`${r.key}~${k}`)}" value="${esc(onceValue(p, r.key, k))}" maxlength="200" ${k === 'name' ? 'list="prj-once-tests"' : k === 'duration' ? 'placeholder="ör. 2 saat"' : ''} spellcheck="false" autocomplete="off"></label>`).join('')}
        <div class="wide"><div class="prj-area-head"><span class="field-label">Kontrol / test parametreleri</span><span class="flex"></span>${onceValue(p, r.key, 'params') === onceUsual(p, r.key, 'params') ? '' : `<button type="button" class="link-btn" data-p="params-usual" data-key="${esc(r.key)}">Standart metne dön</button><button type="button" class="link-btn" data-p="params-keep" data-key="${esc(r.key)}" title="Bundan sonra bütün projelerde bu metin gelir">Bu metni standart yap</button>`}</div><textarea class="input" rows="5" data-fill="${esc(`${r.key}~params`)}" maxlength="3000" aria-label="Kontrol / test parametreleri">${esc(onceValue(p, r.key, 'params'))}</textarea></div></div>`;
    const row = (r) => `<div class="prj-once"><label class="prj-check"><input type="checkbox" data-once="${esc(r.key)}" ${r.on ? 'checked' : ''}><span>${esc(r.label)}</span></label>${r.wanted && ![FOLLOW_UP.id, RISK.id].includes(r.form) ? '<small class="prj-chip st-active">bu test için öneriliyor</small>' : ''}${r.form === RISK.id && progress ? `<span class="muted small">${progress.done}/${progress.all} soru yanıtlandı</span>` : ''}<span class="flex"></span>${r.file ? `<button type="button" class="link-btn" data-file="${esc(r.file.name)}" title="${esc(formatDateTime(r.file.at))}">${icon('external', 14)}Excel’i aç</button>` : ''}${r.form === RISK.id && riskAsks ? `<button type="button" class="btn small" data-p="risk">${icon('notes', 14)}Bilgisayarda doldur</button>` : ''}</div>${r.form === FOLLOW_UP.id && r.on ? typing(r) : ''}`;
    const part = (title, list) => (list.length ? `<div class="prj-form-row"><div class="prj-form-head"><b>${title}</b></div>${list.map(row).join('')}</div>` : '');
    return `<section class="prj-files prj-forms">
      <header><h3>Test öncesi belgeler</h3><span class="flex"></span>${load}<button type="button" class="link-btn" data-p="section">${icon('external', 14)}Klasörde göster</button></header>
      ${part('Takip formu', rows.filter((r) => r.form === FOLLOW_UP.id))}
      <datalist id="prj-once-tests">${texts.map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>
      ${part('Kontrol listeleri', rows.filter((r) => ![FOLLOW_UP.id, RISK.id].includes(r.form)))}
      ${part('Risk analizi', rows.filter((r) => r.form === RISK.id))}
      <div class="prj-form-row prj-once-foot"><label><span class="field-label">Test mühendisi</span><input class="input" type="text" data-engineer value="${esc(state.settings.engineer)}" maxlength="80" spellcheck="false" autocomplete="off"></label>
        <span class="muted small">İmzalar ve test sırasında yazılacak yerler boş kalır. Cihaz listesi çıktıya girmez; Excel olarak Formlar’da durur.</span><span class="flex"></span>
        <button type="button" class="btn primary" data-p="once-print" ${n ? '' : 'disabled'}>${icon('notes', 15)}Çıktıyı hazırla (${n})</button></div>
      ${rest.length ? `<div class="prj-form-row"><div class="prj-form-head"><b>Hazırlanan çıktı</b></div>${rest.map(fileHtml).join('')}</div>` : ''}
      <p class="hint prj-once-hint">Çıktı doldurulup imzalandıktan sonra taranmış hâli <button type="button" class="link-btn" data-tab="form">Formlar</button> bölümüne eklenir.</p>
    </section>`;
  }
  async function printOnce(p) {
    const want = onceRows(p).filter((r) => r.on).map(({ form, testId }) => ({ form, testId }));
    const done = toast('Belgeler hazırlanıyor…', { timeout: 185000 });
    const engineer = engineerNow();
    await saveOnce();
    const r = await api.projects.makeForms(p.id, want, engineer);
    done();
    if (!r.ok) return toast(r.error, { error: true, timeout: 9000 });
    await scan([p.id]);
    if (r.pdfError) return toast(`${r.made.length} Excel hazırlandı, ama tek PDF yapılamadı: ${r.pdfError}`, { error: true, timeout: 12000 });
    toast(`${r.made.length} belge tek PDF’te hazır, yazdırabilirsin.`);
    open(p.id, { section: 'once' }, r.pdf);
  }
  async function loadBlanks() {
    const x = await api.projects.pickForms();
    if (!x.ok) return toast(x.error, { error: true });
    if (x.added.length) toast(`${x.added.length} boş form yüklendi; bütün projelerde kullanılır.`);
    if (x.failed.length) toast(`Yüklenemedi: ${x.failed.map((f) => `${f.name} (${f.error})`).join(', ')}`, { error: true, timeout: 12000 });
    return readBlanks();
  }

  // ---------------------------------------------------------------- filled in

  // The device list in Excel follows the devices chosen.
  const devicesSeen = new Map();
  const devicesDue = new Map();
  function followDevices() {
    for (const p of state.projects) {
      const now = p.instruments.join();
      const before = devicesSeen.get(p.id);
      devicesSeen.set(p.id, now);
      if (before === undefined || before === now || p.archived || over(p)) continue;
      clearTimeout(devicesDue.get(p.id));
      devicesDue.set(p.id, setTimeout(() => makeDeviceList(p.id), 1200));
    }
  }
  async function makeDeviceList(id, say = false) {
    if (!project(id)) return;
    const r = await api.projects.deviceList(id);
    if (!r.ok) return toast(`Cihaz listesi: ${r.error}`, { error: true });
    if (r.none) return say && toast('Cihaz listesinin boş Excel’i yüklenmemiş (Test öncesi › Boş formları yükle).', { error: true });
    if (say) toast('Cihaz listesi yenilendi.');
    return scan([id]);
  }

  async function joinForms(p) {
    const files = (scans.get(p.id)?.sections.form ?? []).filter((f) => !f.dir && !isJoined(f.name) && !/^YAZDIRILACAK/i.test(f.name));
    const place = (f) => (formOf(f.name) ? FORMS.indexOf(formOf(f.name)) : FORMS.length);
    files.sort((a, b) => place(a) - place(b));
    const missing = FORMS.filter((x) => !files.some((f) => doneFormOf(f.name) === x));
    const body = document.createElement('div');
    body.className = 'prj-form-notes';
    body.innerHTML = `${missing.length ? `<div class="prj-ask"><b>Eksik görünenler</b><p>${esc(missing.map((x) => x.label).join(', '))}</p></div>` : ''}<div class="prj-want">${files.map((f) => `<label class="prj-check"><input type="checkbox" data-join-file="${esc(f.name)}" ${isPrepared(f.name) ? '' : 'checked'}><span>${esc(f.name)}</span>${isPrepared(f.name) ? '<small class="muted">doldurulmamış</small>' : ''}</label>`).join('')}</div>`;
    const names = await modal({
      title: 'Formları tek PDF yap',
      body,
      buttons: [{ label: 'Vazgeç', value: null }, { label: 'Tek PDF yap', primary: true, value: () => [...body.querySelectorAll('[data-join-file]:checked')].map((x) => x.dataset.joinFile) }],
    });
    if (!names) return;
    const done = toast('Formlar tek PDF yapılıyor…', { timeout: 600000 });
    const r = await api.projects.joinForms(p.id, names);
    done();
    if (!r.ok) return toast(r.error, { error: true, timeout: 12000 });
    await scan([p.id]);
    toast(`${r.pages} sayfalık tek PDF hazır.`, { action: { label: 'Aç', run: () => open(p.id, { section: 'form' }, r.name) }, timeout: 9000 });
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
    const r = api.phone ? await phoneDialog({ id: p.id, form: FORMS.find((f) => f.key === key), onCamera: () => (api.phone.focus(null), addToForm(p, key)) }) : 'camera';
    if (r === 'camera') addToForm(p, key);
  }
  api.phone?.onSaved(({ id, name }) => {
    const from = project(id);
    toast(`Telefondan “${name}” geldi${from?.parent ? ` (${from.name})` : ''}.`);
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

  // One invoice for the project, with the tests of its sub-projects.
  async function toInvoice(p) {
    const all = family(p);
    if (!all.some((x) => x.tests.length)) return toast('Önce Data sekmesinden test başlığı ekle; fatura satırları testlerden oluşur.', { error: true });
    const rows = [];
    for (const x of all.filter((y) => y.status !== 'cancelled')) {
      const d = await api.projects.days(x.id);
      if (!d.ok) return toast(d.error, { error: true });
      rows.push(...invoiceRows(x, state, d.days));
    }
    const r = await A.run({ type: 'project/invoice', id: p.id, rows });
    if (!r) return;
    onInvoice(r.invoiceId);
    toast(r.created ? 'Fatura oluşturuldu.' : r.added ? `Faturaya ${r.added} satır eklendi.` : 'Faturada eklenecek yeni satır yok.');
  }
  const invoiceIdOf = (p) => (state.invoices.some((i) => i.id === p.invoiceId) ? p.invoiceId : null);

  // Shows what would be copied where, and lets the user decide about what is
  // already there, before anything is.
  async function send(p) {
    if (!state.settings.serverDir && !state.settings.mfilesDir) {
      const go = await modal({ title: 'Sunucuya aktar', body: '<p>Sunucudaki proje takip klasörü henüz seçilmedi. Yıl klasörlerinin bulunduğu klasörü bir kez göstermen yeter; projenin yılını ve kodunu uygulama bulur.</p><p class="hint">Klasör seçince kopyalama başlamaz, önce liste gösterilir.</p>', buttons: [{ label: 'Vazgeç', value: null }, { label: 'Sunucu klasörünü seç', primary: true, value: true }] });
      const dir = go && (await api.projects.pickDir(''));
      if (!dir) return;
      await A.run({ type: 'settings/update', patch: { serverDir: dir } });
    }
    // The server gets the same arrangement: sub-projects inside RAPOR.
    const beside = partsOf(p).filter((x) => scans.get(x.id)?.misplaced);
    if (beside.length) {
      const move = await modal({ title: 'Önce klasör düzeni', body: `<p>${esc(beside.map((x) => x.name).join(', '))} klasörü RAPOR’un dışında duruyor. Böyle aktarılırsa sunucuda da dışarıda kalır.</p>`, buttons: [{ label: 'Vazgeç', value: null }, { label: 'RAPOR içine taşı ve devam et', primary: true, value: true }] });
      if (!move) return;
      for (const x of beside) {
        const r = await api.projects.movePart(x.id);
        if (!r.ok) return toast(`${x.name}: ${r.error}`, { error: true, timeout: 9000 });
      }
      await rescan();
    }
    const reading = toast('Hedef klasör okunuyor…', { timeout: 3600000 });
    const plan = await api.projects.sendPlan(p.id);
    reading();
    if (!plan.ok) return toast(plan.error, { error: true, timeout: 9000 });
    const pick = (x, file, choices) => `<label class="prj-decide"><span title="${esc(file)}">${esc(file)}</span><select class="input" data-decide="${x.key}" data-of="${esc(file)}">${choices.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`;
    const placeHtml = (x) => {
      if (x.error) return `<h3>${esc(x.label)}</h3><p class="prj-form-warn">${esc(x.error)}</p>`;
      // Offers put there by someone else, perhaps under another name.
      const offers = x.offers.length && x.newOffers.length;
      return `<h3>${esc(x.label)}</h3><p class="prj-to">${esc(x.folder)}</p>
        <p>${x.exists ? 'Proje klasörü orada var, içine eklenecek.' : 'Proje klasörü orada yok, proje koduyla yeni klasör açılacak.'} ${x.copy ? `${x.copy} dosya kopyalanacak (${formatSize(x.bytes)}).` : 'Yeni dosya yok.'}${x.same ? ` ${x.same} dosya zaten aynı.` : ''}</p>
        ${offers ? `<div class="prj-ask"><b>Sunucuda teklif zaten yüklü</b><p>Oradakiler: ${esc(x.offers.join(', '))}</p>${x.newOffers.map((f) => pick(x, f, [['skip', 'Ekleme'], ['add', 'Yine de ekle']])).join('')}</div>` : ''}
        ${x.conflicts.length ? `<div class="prj-ask"><b>Orada farklı bir sürümü olan dosyalar</b>${x.conflicts.map((f) => pick(x, f, [['keep', 'Oradaki kalsın'], ['both', 'Benimkini yanına ekle'], ['replace', 'Benimkiyle değiştir']])).join('')}</div>` : ''}`;
    };
    const ready = plan.plans.filter((x) => !x.error);
    const body = document.createElement('div');
    body.className = 'prj-form-notes prj-send';
    body.innerHTML = plan.plans.map(placeHtml).join('') + (ready.some((x) => x.key === 'server') ? '<label class="prj-check prj-clear"><input type="checkbox" data-clear><span>Aktarım bitince data ve fotoğrafları bu bilgisayardan kaldır<small>Her dosya önce sunucudakiyle karşılaştırılır; yalnız birebir aynı olanlar Geri Dönüşüm Kutusu’na gider. Rapor, teklif ve formlar burada kalır.</small></span></label>' : '');
    const go = await modal({
      title: 'Sunucuya aktar',
      body,
      className: 'wide',
      buttons: ready.length
        ? [
            { label: 'Vazgeç', value: null },
            {
              label: 'Aktarmayı başlat',
              primary: true,
              value: () => {
                const decide = {};
                for (const s of body.querySelectorAll('[data-decide]')) (decide[s.dataset.decide] ??= {})[s.dataset.of] = s.value;
                return { decide, folders: Object.fromEntries(ready.map((x) => [x.key, x.folder])), clear: !!body.querySelector('[data-clear]')?.checked };
              },
            },
          ]
        : [{ label: 'Kapat', primary: true, value: null }],
    });
    if (!go) return;
    const done = toast(go.clear ? 'Aktarılıyor ve karşılaştırılıyor…' : 'Aktarılıyor…', { timeout: 3600000 });
    const r = await api.projects.send(p.id, go);
    done();
    if (!r.ok) return toast(r.error, { error: true, timeout: 9000 });
    rescan();
    const gone = (x) => (x.cleared?.count ? `${x.cleared.count} data ve foto dosyası (${formatSize(x.cleared.bytes)}) bu bilgisayardan kaldırıldı` : '');
    const clean = r.results.every((x) => !x.error && !x.conflicts.length && !x.failed.length && !x.cleared?.kept.length);
    if (clean) return toast(r.results.map((x) => [`${x.label}: ${x.copied ? `${x.copied} dosya aktarıldı` : 'her şey güncel'}`, gone(x)].filter(Boolean).join(', ')).join(' · '), { timeout: 9000 });
    const list = (title, items) => (items?.length ? `<b>${title}</b><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    modal({
      title: 'Aktarma sonucu',
      body: `<div class="prj-form-notes">${r.results.map((x) => `<h3>${esc(x.label)}</h3>${x.error ? `<p>${esc(x.error)}</p>` : `<p>${x.copied} dosya aktarıldı.${gone(x) ? ` ${gone(x)}.` : ''}</p>${list('Orada farklı bir sürümü olduğu için dokunulmadı', x.conflicts)}${list('Aktarılamadı', x.failed.map((f) => `${f.name}: ${f.error}`))}${list('Sunucudakiyle aynı olmadığı için bu bilgisayarda bırakıldı', x.cleared?.kept)}`}`).join('')}</div>`,
      className: 'wide',
      buttons: [{ label: 'Kapat', primary: true, value: null }],
    });
  }

  // ---------------------------------------------------------------- M-Files

  // Asks M-Files; with several vaults the user first says which.
  // byHand(): what to offer when the computer does not let Xloer reach M-Files.
  async function askMf(text, run, byHand) {
    const done = toast(text, { timeout: 3600000 });
    let r = await run();
    done();
    if (!r.ok && /kasa/.test(r.error)) {
      const s = await api.mfiles.state();
      if (s.ok && s.vaults.length > 1) {
        const vault = await modal({ title: 'M-Files kasası', body: '<p>Projelerin bulunduğu kasayı seç.</p>', buttons: s.vaults.map((v) => ({ label: v, value: v })) });
        if (!vault) return null;
        await A.run({ type: 'settings/update', patch: { mfilesVault: vault } });
        r = await run();
      }
    }
    if (r.ok) return r;
    if (r.code === 'BLOCKED' && byHand) await byHand(r.error);
    else toast(r.error, { error: true, timeout: 9000 });
    return null;
  }

  // The user puts the file into M-Files with their own hands.
  async function uploadByHand(p, section, name, why) {
    const report = section === 'rapor';
    const top = topOf(p);
    const body = document.createElement('div');
    body.className = 'prj-form-notes';
    body.innerHTML = `<p>${esc(why)}</p><p><b>${esc(name)}</b> dosyasını elle yükleyebilirsin:</p>
      <ol class="prj-steps"><li>M-Files’ta projeyi aç.${top.mfiles?.url ? ' <button type="button" class="btn small" data-mf-open>M-Files’ta aç</button>' : ''}</li><li>Dosyayı oraya sürükle. <button type="button" class="btn small" data-mf-file>Dosyayı göster</button></li><li>Yüklenince aşağıdan işaretle.</li></ol>
      ${report ? `<label><span class="field-label">M-Files’ın verdiği rapor numarası</span><input class="input" type="text" data-mf-no value="${esc(p.info.reportNo)}" maxlength="60" spellcheck="false" autocomplete="off"></label>` : ''}`;
    body.addEventListener('click', async (e) => {
      const open = e.target.closest('[data-mf-open]');
      if (!open && !e.target.closest('[data-mf-file]')) return;
      const r = await (open ? api.mfiles.open(top.id) : api.projects.reveal(p.id, section, name));
      if (!r.ok) toast(r.error, { error: true });
    });
    const done = await modal({ title: 'M-Files’a elle yükle', body, sticky: true, buttons: [{ label: 'Kapat', value: null }, { label: 'Yüklendi olarak işaretle', primary: true, value: () => ({ no: body.querySelector('[data-mf-no]')?.value.trim() }) }] });
    if (!done) return;
    if (done.no) await A.run({ type: 'project/update', id: p.id, patch: { info: { reportNo: done.no } } });
    await A.run({ type: 'project/sent', id: p.id, place: report ? 'mfiles' : 'forms', folder: '' });
  }

  async function loadCard(p) {
    const r = await askMf('M-Files’tan okunuyor…', () => api.mfiles.load(p.id));
    if (r) showCard(project(p.id));
  }

  async function showCard(p) {
    const again = await modal({
      title: 'M-Files bilgileri',
      body: `<dl class="prj-mf">${p.mfiles.props.map((x) => `<dt>${esc(x.name)}</dt><dd>${esc(x.value)}</dd>`).join('')}</dl><p class="hint">Son okuma: ${esc(formatDateTime(p.mfiles.at))}. Müşteri, teklif numarası ve numune kabul tarihi projeye yazıldı.</p>`,
      className: 'wide',
      buttons: [...(p.mfiles.url ? [{ label: 'M-Files’ta aç', value: 'open' }] : []), { label: 'Yeniden yükle', value: 'load' }, { label: 'Kapat', primary: true, value: null }],
    });
    if (again === 'load') return loadCard(p);
    if (again !== 'open') return;
    const r = await api.mfiles.open(p.id);
    if (!r.ok) toast(r.error, { error: true });
  }

  // Into M-Files by its own window; the report's number comes back from there.
  async function reportToMf(p, name, at) {
    const run = async (kind) => {
      if (p.report !== kind) await A.run({ type: 'project/update', id: p.id, patch: { report: kind } });
      const r = await askMf('M-Files penceresinde bilgileri tamamlayıp Oluştur’a bas…', () => api.mfiles.report(p.id, name, kind), (why) => uploadByHand(p, 'rapor', name, why));
      if (!r || r.cancelled) return;
      toast(r.number ? `M-Files’a yüklendi. Rapor numarası ${r.number} projeye yazıldı; yeni taslakta kendiliğinden yer alır.` : 'M-Files’a yüklendi.', { timeout: 10000 });
    };
    if (p.report) return run(p.report);
    menuAt(at, REPORT_KINDS.map((k) => ({ label: k.label, icon: 'notes', action: () => run(k.id) })));
  }

  async function formsToMf(p, name) {
    const r = await askMf('M-Files penceresinde sınıfı seçip bilgileri tamamla, Oluştur’a bas…', () => api.mfiles.forms(p.id, name), (why) => uploadByHand(p, 'form', name, why));
    if (r && !r.cancelled) toast(`Formlar M-Files’a yüklendi${r.cls ? ` (${r.cls})` : ''}.`);
  }

  // What the project has for M-Files, each with its own button.
  async function toMfiles(p) {
    const of = p.parent ? [p] : family(p);
    const files = of.flatMap((x) => {
      const s = scans.get(x.id)?.sections;
      const row = (kind, name) => ({ x, kind, name });
      const joined = s?.form.find((f) => isJoined(f.name));
      return [
        ...(s?.rapor ?? []).filter((f) => !f.dir && isReportFile(f.name) && !f.name.includes(DRAFT_MARK)).map((f) => row('report', f.name)),
        ...(joined ? [row('forms', joined.name)] : s?.form.length ? [row('join', '')] : []),
      ];
    });
    const sent = (r) => (r.kind === 'join' ? null : r.x.sent[r.kind === 'report' ? 'mfiles' : 'forms']);
    if (!files.length) return modal({ title: 'M-Files’a aktar', body: '<p>Yüklenecek belge yok. Raporu Rapor bölümüne, doldurulmuş formları Formlar bölümüne ekle.</p>', buttons: [{ label: 'Kapat', primary: true, value: null }] });
    const body = document.createElement('div');
    body.className = 'prj-form-notes';
    body.innerHTML = `<p>Hangisi yüklensin? Seçilen belge M-Files’ın kendi penceresinde, projeye bağlı olarak açılır; orada Oluştur’a basınca yüklenir.</p><div class="prj-mf-list">${files.map((r, i) => `<label class="prj-mf-row"><input type="radio" name="mf-file" value="${i}" ${i === Math.max(0, files.findIndex((f) => !sent(f))) ? 'checked' : ''}><span><b>${r.kind === 'report' ? 'Rapor' : 'Test formları'}${of.length > 1 ? ` · ${esc(r.x.parent ? r.x.name : labelOf(r.x))}` : ''}</b><small>${r.kind === 'join' ? 'Tek PDF henüz yapılmadı; önce o hazırlanır' : esc(r.name)}</small></span>${sent(r) ? `<em class="prj-chip sent">${icon('completed', 12)}${esc(formatDateTime(sent(r).at))}</em>` : ''}</label>`).join('')}</div>`;
    const pick = await modal({ title: 'M-Files’a aktar', body, className: 'wide', buttons: [{ label: 'Vazgeç', value: null }, { label: 'M-Files’ta aç', primary: true, value: () => files[Number(body.querySelector('[name="mf-file"]:checked').value)] }] });
    if (!pick) return;
    if (pick.kind === 'join') return joinForms(pick.x);
    if (pick.kind === 'forms') return formsToMf(pick.x, pick.name);
    return reportToMf(pick.x, pick.name, el.querySelector('[data-p="mf-send"]'));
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
  // p: the project with what goes into its report (forReport).
  function reportNotes(p, kind, homes, testDay) {
    const en = reportLang(kind) === 'en';
    const out = [];
    if (!p.tests.length) out.push('Test eklenmedi (Data veya Foto sekmesinden eklenir).');
    for (const t of p.tests) {
      const filesOf = (group) => testFiles(homes.find((x) => x.tests.some((y) => y.id === t.id)).id, t.id, group);
      const miss = [!t.standard && 'standart', !t.duration && 'süre', en && !t.nameEn && 'İngilizce ad', !(en ? t.procedureEn : t.procedure) && 'prosedür', !(en ? t.resultEn : t.result) && 'sonuç', ...fieldsOf(t).filter((f) => !f.value).map((f) => f.label.toLocaleLowerCase('tr')), !filesOf('once').length && 'önce fotoğrafı', !filesOf('sonra').length && 'sonra fotoğrafı', !filesOf('veri').some(isPicture) && 'veri grafiği'].filter(Boolean);
      if (miss.length) out.push(`${t.name}: ${miss.join(', ')} yok.`);
    }
    const used = p.instruments.map((id) => state.instruments.find((i) => i.id === id)).filter(Boolean);
    if (!used.length) out.push('Cihaz seçilmedi (Cihazlar sekmesi).');
    for (const i of used) if (calState(i, testDay ?? todayStr()) === 'over') out.push(`${instrumentName(i)} ${i.serial}: kalibrasyonu ${testDay ? 'testten önce bitmiş' : 'geçmiş'} (${dayText(i.cal)}).`);
    for (const h of homes) {
      for (const [key, label] of [['foto', 'FOTO'], ['data', 'DATA']]) {
        const loose = scans.get(h.id)?.sections?.[key]?.length ?? 0;
        if (loose) out.push(`${homes.length > 1 ? `${h.name}: ` : ''}${label} klasöründe teste bağlı olmayan ${loose} dosya/klasör var; rapora girmez.`);
      }
    }
    return out;
  }

  async function makeReport(p, kindId) {
    if (!api.projects) return toast('Rapor yalnız masaüstü uygulamasında hazırlanır.', { error: true });
    const kind = REPORT_KINDS.find((k) => k.id === kindId);
    if (p.report !== kindId) await A.run({ type: 'project/update', id: p.id, patch: { report: kindId } });
    const ready = templates?.[kindId].sablon.some((f) => /\.(docx|dotx)$/i.test(f.name));
    const chosen = joined(p);
    const homes = [p, ...chosen];
    const whole = forReport(p, state.projects, chosen);
    // From the project's name and photos; typed over only when wrong.
    const days = (await Promise.all(homes.map((x) => api.projects.days(x.id)))).flatMap((d) => (d.ok && d.days.all) || []).sort();
    // The last day of the tests: as typed, else as the photos say.
    const typed = [...String(whole.info.tested ?? '').matchAll(/\d{1,2}[./-]\d{1,2}[./-]\d{4}/g)].map((m) => parseDay(m[0])).filter(Boolean).sort();
    const notes = reportNotes(whole, kindId, homes, typed.at(-1) ?? days.at(-1));
    const known = state.invoices.map((i) => i.customer);
    // A sub-project also has what was typed for the main project.
    const own = reportInfo({ ...whole, info: p.parent ? forReport({ ...p, info: {} }, state.projects).info : {} }, days.length ? [days[0], days.at(-1)] : null, known);
    const now = { ...own, ...Object.fromEntries(Object.entries(p.info).filter(([, v]) => v)) };
    const FOUND = [['customer', 'Müşteri'], ['orderNo', 'İstek numarası'], ['tested', 'Deney tarihi']];
    const body = document.createElement('div');
    body.className = 'prj-form';
    body.innerHTML = `${ready ? '' : '<p class="prj-form-warn wide">Bu türün Word şablonu (.docx) yüklü değil. Ayarlar › Rapor şablonları’ndan yükleyince taslak hazırlanabilir.</p>'}
      <label class="wide"><span class="field-label">Numunenin kabul tarihi</span><input class="input" type="date" data-day value="${esc(parseDay(whole.info.received) ?? '')}" autofocus></label>
      <div class="prj-found wide">${FOUND.map(([k, label]) => `<label><span>${label}</span><input class="input" type="text" data-key="${k}" value="${esc(now[k])}" placeholder="${k === 'tested' ? 'fotoğraf yok' : 'başlıkta yok'}" spellcheck="false" autocomplete="off"></label>`).join('')}</div>
      ${notes.length ? `<div class="prj-form-notes wide"><b>Taslakta eksik kalacaklar</b><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}`;
    // Kept only where it differs, so later photos still move the dates.
    const read = () => ({
      ...Object.fromEntries([...body.querySelectorAll('[data-key]')].map((x) => [x.dataset.key, x.value.trim() === own[x.dataset.key] ? '' : x.value.trim()])),
      received: dayText(body.querySelector('[data-day]').value),
    });
    const r = await modal({
      title: `${kind.label} taslağı${p.parent ? ` · ${p.name}` : chosen.length ? ` · ${chosen.length} alt proje` : ''}`,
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
    const made = await api.projects.report(p.id, chosen.map((x) => x.id));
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
    const key = box.contains(a) ? ['cap', 'val', 'fill', 'join', 'customer', 'once', 'pick', 'tab', 'kind', 'file', 'p'].filter((k) => a.dataset[k]).map((k) => `[data-${k}="${CSS.escape(a.dataset[k])}"]`)[0] : null;
    const typed = a.dataset?.cap || a.dataset?.val || a.dataset?.fill || a.dataset?.customer ? a.value : null;
    box.innerHTML = `
      <header class="inv-head">
        <button type="button" class="icon-btn prj-back" data-p="back" title="${p.parent ? 'Projeye dön (Esc)' : 'Projelere dön (Esc)'}">${icon('chevronRight')}</button>
        <div class="hd-title"><div class="hd-date prj-meta">${p.parent ? `<button type="button" class="link-btn" data-part="${esc(p.parent)}" title="Projeye dön">${esc(topOf(p).name)}</button>` : `${esc(formatDateTime(p.createdAt))}<label title="Başlıktan okunur; yanlışsa üzerine yaz. Boş bırakılırsa yine başlıktan okunur."><span>Müşteri</span><input class="input" type="text" data-customer="1" value="${esc(customerOf(p))}" list="prj-customers" spellcheck="false" autocomplete="off"></label><datalist id="prj-customers">${knownCustomers(state).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>${api.mfiles ? `<button type="button" class="link-btn" data-p="${p.mfiles ? 'mf-show' : 'mf-load'}" title="Projenin M-Files kartındaki bilgiler">${icon('download', 14)}${p.mfiles ? 'M-Files bilgileri' : 'Bilgileri M-Files’tan yükle'}</button>` : ''}`}</div><h1 class="list-title"><span class="name" title="${esc(p.name)}">${esc(p.name)}</span><button type="button" class="icon-btn small" data-p="rename-project" title="Adını değiştir">${icon('edit', 15)}</button></h1></div>
        ${statusChip(p, sentChips(p))}
        <button type="button" class="btn${p.notes ? ' has-note' : ''}" data-p="notes">${icon('notes', 15)}${p.notes ? 'Açıklama var' : 'Açıklama'}</button>
        ${
          p.parent
            ? ''
            : `${partsOf(p).length ? '' : `<button type="button" class="btn" data-p="part-new" title="Birden fazla test grubu varsa her birine ayrı data, foto, form ve rapor yeri aç">${icon('plus', 15)}Alt proje</button>`}
        <button type="button" class="btn" data-p="invoice">${icon('completed', 15)}${invoiceIdOf(p) ? 'Faturayı aç' : 'Fatura oluştur'}</button>
`
        }
        ${api.mfiles ? `<button type="button" class="btn primary" data-p="mf-send" title="Rapor ve formlar, M-Files’ın kendi penceresiyle yüklenir" ${missing ? 'disabled' : ''}>${icon('upload', 15)}M-Files’a aktar</button>` : ''}
        <button type="button" class="btn primary" data-p="send" title="${p.parent ? 'Bütün proje, alt projeleriyle birlikte' : 'Proje klasörü'} sunucudaki yılın klasörüne kopyalanır; önce neyin nereye gideceği gösterilir" ${topOf(p).folder ? '' : 'disabled'}>${icon('upload', 15)}Sunucuya aktar</button>
        <button type="button" class="btn" data-p="folder" ${missing ? 'disabled' : ''}>${icon('folder', 15)}Klasörü aç</button>
        <button type="button" class="icon-btn" data-p="menu" title="Diğer">${icon('more')}</button>
      </header>
      ${stripHtml(p)}
      <div class="inv-tools">
        <div class="seg prj-tabs" role="tablist" aria-label="Proje bölümleri">${tabsOf(p).map((x) => `<button type="button" role="tab" aria-selected="${x.key === tab}" data-tab="${x.key}">${esc(x.label)} <span class="muted small">${count(p.id, x.key)}</span></button>`).join('')}</div>
      </div>
      <div class="inv-body scroll">
        ${allSent(p) ? `<p class="prj-sent-all">${icon('completed', 17)}<span>Bu iş kapandı: evraklar tarandı, proje M-Files’a ve sunucuya yüklendi.</span>${topOf(p).sent.server.folder ? '<button type="button" class="link-btn" data-p="open-server">Sunucuda aç</button>' : ''}</p>` : ''}
        ${info?.misplaced ? `<div class="prj-missing">${icon('folder', 18)}<div><b>Bu alt projenin klasörü projenin ana klasörleri arasında</b><span>Yeni düzende RAPOR klasörünün içinde duruyor.</span></div><button type="button" class="btn" data-p="move-part">RAPOR içine taşı</button></div>` : ''}
        ${p.cleared && PER_TEST.includes(tab) ? `<div class="prj-missing">${icon('upload', 18)}<div><b>Data ve fotoğraflar sunucuda</b><span>${esc(formatDateTime(p.cleared))} tarihinde aktarılıp bu bilgisayardan kaldırıldı.</span></div><button type="button" class="btn" data-p="open-server">Sunucuda aç</button></div>` : ''}
        ${p.notes ? `<button type="button" class="prj-notes" data-p="notes" title="Açıklamayı düzenle">${esc(p.notes)}</button>` : ''}
        ${
          missing
            ? `<div class="prj-missing">${icon('alert', 18)}<div><b>${p.folder ? 'Proje klasörü bulunamadı' : 'Bu işin klasörü henüz gösterilmedi'}</b><span>${esc(p.folder || 'Takip listesinden geldi. Klasörünü göster ya da listede “Klasörden al”ı kullan.')}</span></div><button type="button" class="btn" data-p="relocate">Klasörü göster</button></div>`
            : tab === OVERVIEW
              ? overviewHtml(p)
            : tab === EQUIPMENT
              ? equipmentHtml(p)
              : PER_TEST.includes(tab)
                ? testsHtml(p, s)
                : tab === 'once'
                  ? onceHtml(p)
                : tab === 'form'
                  ? formsHtml(p)
                : `${tab === 'rapor' ? reportHtml(p) : ''}${filesHtml(s, info?.sections[tab] ?? [], tab === 'rapor' ? 'Bu projenin raporları' : `${s.label} dosyaları`, p)}${isOld(p) ? '<p class="hint">Klasörden alınan bu projede yalnız teklifler ve raporlar gösterilir. Durumunu “Devam ediyor” yaparsan bütün bölümleri açılır.</p>' : ''}`
        }
      </div>`;
    box.querySelector('.inv-body').scrollTop = scroll;
    const again = key && box.querySelector(key);
    if (again && typed != null) again.value = typed;
    again?.focus();
    if (!missing && PER_TEST.includes(tab)) loadThumbs(p);
    if (!missing && tab === EQUIPMENT) findDevices();
  }

  function filesHtml(s, files, title, p) {
    const taken = takenFiles(p, s.key);
    return `<section class="prj-files">
      <header><h3>${esc(title)}</h3><span class="muted small mono" title="Dosyaların kopyalandığı klasör">${esc(s.path.join(' › '))}</span><span class="flex"></span>
        <button type="button" class="link-btn" data-p="section">${icon('external', 14)}Klasörde göster</button>
        <button type="button" class="btn small" data-p="add">${icon('plus', 14)}Dosya ekle</button></header>
      ${files.map((f) => (s.key === 'rapor' && isReportFile(f.name) ? `<div class="prj-doc">${fileHtml(f)}${/\.docx?$/i.test(f.name) ? `<button type="button" class="btn small" data-p="pdf" data-doc="${esc(f.name)}">PDF’e bas</button>` : ''}${api.mfiles ? `<button type="button" class="btn small" data-p="mf-report" data-doc="${esc(f.name)}" title="M-Files’ın kendi penceresi açılır; rapor numarası oradan alınır">M-Files’a yükle</button>` : ''}</div>` : fileHtml(f))).join('') + taken.map((f) => `<button type="button" class="prj-file" data-taken="${esc(f)}" title="${esc(f)} (aç)">${icon('notes', 16)}<span>${esc(f)}</span></button>`).join('') || '<p class="empty">Henüz dosya yok.</p>'}
    </section>`;
  }

  function draw() {
    const p = project(openId);
    if (p && !tabsOf(p).some((x) => x.key === tab)) tab = p.parent ? 'data' : tabsOf(p)[0].key;
    el.classList.toggle('one', !!p);
    el.dataset.open = p?.id ?? '';
    if (p) drawOne(p);
    else drawList();
  }

  function render(next, id) {
    state = next;
    const entered = !shown || openId !== id;
    shown = true;
    const before = openId;
    openId = id && project(id) ? id : null;
    if (openId !== before) api.phone?.current(openId);
    // From the list, a divided project opens on how far its parts are.
    if (openId && !before && partsOf(project(openId)).length) tab = OVERVIEW;
    const unread = state.projects.filter((p) => !scans.has(p.id) && (!p.archived || p.id === id)).map((p) => p.id);
    followDevices();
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
    const WAYS = { hand: ['Elle', 'Oluştur'], make: ['M-Files’ta proje aç', 'M-Files’ta devam et'], find: ['M-Files’tan getir', 'Getir'] };
    let way = 'hand';
    try {
      if (api.mfiles && WAYS[localStorage.getItem(WAY_KEY)]) way = localStorage.getItem(WAY_KEY);
    } catch {}
    const body = document.createElement('div');
    body.innerHTML = `${api.mfiles ? `<div class="seg prj-way" role="radiogroup" aria-label="Nasıl açılsın">${Object.entries(WAYS).map(([k, [label]]) => `<button type="button" role="radio" data-way="${k}">${label}</button>`).join('')}</div>` : ''}
      <div data-for="hand"><label class="field-label" for="prj-new-name">Proje adı</label>
      <input class="input" id="prj-new-name" type="text" maxlength="100" autofocus spellcheck="false" autocomplete="off">
      <label class="field-label spaced" for="prj-new-customer">Müşteri</label>
      <input class="input" id="prj-new-customer" type="text" maxlength="100" list="prj-new-customers" spellcheck="false" autocomplete="off"></div>
      <div data-for="make" class="prj-form">${MF_FIELDS.map((f) => `<label${f.type === 'text' && f.name !== 'Teklif No' ? ' class="wide"' : ''}><span class="field-label">${esc(f.name)}${f.must ? ' *' : ''}</span><input class="input" type="${f.type}" data-mf="${esc(f.name)}" ${f.name === 'Müşteri' ? 'list="prj-new-customers"' : ''} maxlength="200" spellcheck="false" autocomplete="off"></label>`).join('')}
        <p class="hint wide">M-Files’ın kendi proje penceresi bu bilgilerle açılır. Kalanları orada doldurup Oluştur’a basınca proje numarası gelir ve klasör burada açılır.</p></div>
      <div data-for="find"><label class="field-label" for="prj-new-code">Proje kodu</label><input class="input" id="prj-new-code" type="text" maxlength="100" spellcheck="false" autocomplete="off">
        <p class="hint">M-Files’ta açılmış projenin adı ve bilgileri okunur, klasörü burada açılır.</p></div>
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
    const showWay = (k) => {
      way = k;
      try {
        localStorage.setItem(WAY_KEY, k);
      } catch {}
      for (const x of body.querySelectorAll('[data-for]')) x.hidden = x.dataset.for !== k;
      for (const x of body.querySelectorAll('[data-way]')) x.setAttribute('aria-checked', String(x.dataset.way === k));
      const main = body.closest('.modal')?.querySelector('.modal-foot .primary');
      if (main) main.textContent = WAYS[k][1];
      body.querySelector(`[data-for="${k}"] input`).focus();
    };
    body.addEventListener('click', (e) => {
      const k = e.target.closest('[data-way]')?.dataset.way;
      if (k) showWay(k);
    });
    body.querySelector('.prj-dir button').addEventListener('click', async () => {
      root = (await api.projects.pickDir(root)) ?? root;
      show();
      name.focus();
    });
    const typed = await modal({
      title: 'Yeni proje',
      body,
      className: 'prj-modal',
      onOpen: () => showWay(way),
      buttons: [
        { label: 'Vazgeç', value: null },
        {
          label: 'Oluştur',
          primary: true,
          value: () => ({
            name: name.value.trim(),
            customer: forWhom.value.trim() === guess() ? '' : forWhom.value.trim(),
            code: body.querySelector('#prj-new-code').value.trim(),
            values: Object.fromEntries([...body.querySelectorAll('[data-mf]')].map((x) => [x.dataset.mf, x.value.trim()])),
          }),
        },
      ],
    });
    if (!typed) return;
    let card = null;
    if (way !== 'hand') {
      if (way === 'make' && !typed.values['Proje Adı']) return toast('Proje adı boş olamaz.', { error: true });
      if (way === 'find' && !typed.code) return toast('Proje kodu boş olamaz.', { error: true });
      const r = await (way === 'make' ? askMf('M-Files penceresinde bilgileri tamamlayıp Oluştur’a bas…', () => api.mfiles.create(typed.values)) : askMf('M-Files’tan okunuyor…', () => api.mfiles.find(typed.code)));
      if (!r || r.cancelled) return;
      card = r.card;
      typed.name = r.title;
      typed.customer = factsFrom(card.props).customer;
      if (r.missing?.length) toast(`M-Files listesinde bulunamadığı için boş bırakıldı: ${r.missing.join(', ')}.`, { timeout: 8000 });
    }
    if (!typed.name) return toast('Proje adı boş olamaz.', { error: true });
    if (!root) root = await api.projects.pickDir('');
    if (!root) return;
    const r = await api.projects.create(typed.name, root, typed.customer);
    if (!r.ok) return toast(card ? `Proje M-Files’ta var (${typed.name}), ama klasörü açılamadı: ${r.error}` : r.error, { error: true, timeout: 12000 });
    if (card) await A.run({ type: 'project/update', id: r.id, patch: { mfiles: card, info: factsFrom(card.props).info } });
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

  // Divides a project: one sub-project per line, each with its own folders.
  async function newPart(from) {
    if (!api.projects) return toast('Alt proje klasörleri yalnız masaüstü uygulamasında oluşturulur.', { error: true });
    const top = topOf(from);
    const body = document.createElement('div');
    body.className = 'prj-form';
    body.innerHTML = `<label class="wide"><span class="field-label">Alt projeler (her satıra bir tane)</span><textarea class="input" rows="4" autofocus spellcheck="false"></textarea></label>
      ${texts.length ? `<div class="wide prj-suggest">${texts.map((x) => `<button type="button" class="btn small" data-add="${esc(x.name)}">${icon('plus', 13)}${esc(x.name)}</button>`).join('')}</div>` : ''}
      <label class="wide prj-check"><input type="checkbox" checked>Her birinin içine aynı adla test başlığı aç</label>
      <p class="hint wide">Her alt projenin kendi Data, Foto, Cihazlar, Formlar ve Rapor bölümü olur. Klasörü RAPOR’un içinde açılır; Teklif ve Fikstür bütün alt projelerde ortaktır.</p>`;
    const box = body.querySelector('textarea');
    body.addEventListener('click', (e) => {
      const name = e.target.closest('[data-add]')?.dataset.add;
      if (name) box.value = [...box.value.split('\n').filter((x) => x.trim()), name].join('\n');
    });
    const typed = await modal({
      title: 'Alt proje ekle',
      body,
      className: 'prj-modal',
      buttons: [
        { label: 'Vazgeç', value: null },
        { label: 'Ekle', primary: true, value: () => ({ names: box.value.split('\n').map((x) => x.trim()).filter(Boolean), tests: body.querySelector('[type="checkbox"]').checked }) },
      ],
    });
    if (!typed) return;
    if (!typed.names.length) return toast('Alt proje adı boş olamaz.', { error: true });
    const made = [];
    for (const name of typed.names) {
      const r = await api.projects.addPart(top.id, name);
      if (!r.ok) {
        toast(`${name}: ${r.error}`, { error: true });
        continue;
      }
      made.push(r.id);
      if (!typed.tests) continue;
      // "Titreşim" is the usual "Titreşim Testi".
      const usual = usualText(name);
      const t = await api.projects.addTest(r.id, { name, ...(usual && Object.fromEntries(['name', 'nameEn', 'standard', 'duration', 'procedure', 'procedureEn'].map((k) => [k, usual[k]]))) });
      if (!t.ok) toast(`${name}: ${t.error}`, { error: true });
    }
    if (!made.length) return;
    toast(made.length > 1 ? `${made.length} alt proje eklendi.` : `“${typed.names.at(-1)}” alt projesi eklendi.`);
    tab = OVERVIEW;
    if (openId === top.id) rescan();
    else onOpen(top.id);
  }

  const bare = (name) => fold(name).replace(/\s+testi?$/, '');
  const usualText = (name) => texts.find((x) => bare(x.name) === bare(name));
  async function renamePart(p) {
    const body = document.createElement('div');
    body.innerHTML = `<label class="field-label" for="prj-part-name">${p.parent ? 'Alt proje adı' : 'Sekmenin adı'}</label><input class="input" id="prj-part-name" type="text" maxlength="${p.parent ? 100 : 60}" value="${esc(p.parent ? p.name : labelOf(p))}" autofocus spellcheck="false" autocomplete="off"><p class="hint">${p.parent ? 'Klasörünün adı değişmez.' : 'Alt projelerin yanındaki sekmede görünür; projenin ve klasörünün adı değişmez. Boş bırakılırsa proje kodu yazar.'}</p>`;
    const name = await modal({ title: 'Adını değiştir', body, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Kaydet', primary: true, value: () => body.querySelector('input').value.trim() }] });
    if (p.parent ? name : name != null) A.run({ type: 'project/update', id: p.id, patch: p.parent ? { name } : { label: name === titleFacts(p.name).code ? '' : name } });
  }

  // A project's folder on the computer gets the new name too.
  async function renameProject(p, typed = p.name) {
    if (!api.projects) return;
    const body = document.createElement('div');
    body.innerHTML = `<label class="field-label" for="prj-name">Proje adı</label><input class="input" id="prj-name" type="text" maxlength="100" value="${esc(typed)}" autofocus spellcheck="false" autocomplete="off"><p class="hint">Bilgisayardaki proje klasörünün adı da değişir; içindeki dosyalar aynı kalır. Fatura, M-Files ve sunucudaki adlar değişmez.</p>`;
    const name = await modal({ title: 'Projenin adını değiştir', body, className: 'prj-modal', buttons: [{ label: 'Vazgeç', value: null }, { label: 'Kaydet', primary: true, value: () => body.querySelector('input').value.trim() }] });
    if (name == null || name === p.name) return;
    await saveOnce();
    const r = await api.projects.rename(p.id, name);
    if (!r.ok) {
      toast(r.error, { error: true, timeout: 9000 });
      return renameProject(p, name);
    }
    toast('Projenin ve klasörünün adı değişti.');
    scan([p.id, ...partsOf(p).map((x) => x.id)]);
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
        return `<label><input type="checkbox" data-year="${y}" checked><b>${y}</b><span>${own.length} proje</span><span class="muted">${reported(own)} projede rapor, ${own.filter((p) => p.offers.length).length} projede teklif var</span></label>`;
      }).join('')}</div>` : '<p>Yeni proje yok.</p>'}
      ${doubt.length ? `<details><summary>Proje olduğu anlaşılmayan ${doubt.length} klasör</summary><div class="prj-take-list">${doubt.map((p, i) => `<label title="${esc(p.folder)}"><input type="checkbox" data-doubt="${i}"><b>${p.year}</b><span>${esc(p.name)}</span></label>`).join('')}</div></details>` : ''}
      ${old.length ? `<p>${old.length} proje zaten listede; rapor ve teklifleri yenilenecek.</p>` : ''}
      <p class="hint">Projeler, raporları ve teklifleri alınır; data ve fotoğraflar alınmaz. Dosyalar yerinde kalır, kopyalanmaz ve değiştirilmez.</p>`;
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
    const parts = [done.added.length && `${done.added.length} proje listeye alındı`, done.updated && `${done.updated} projenin rapor ve teklifleri yenilendi`, done.placed && `${done.placed} projenin klasörü bulundu`, done.linked && `${done.linked} proje faturasıyla eşleşti`].filter(Boolean);
    toast(parts.join(' · '), { timeout: 9000, ...(done.added.length && { action: { label: 'Geri al', run: () => A.run({ type: 'project/remove', ids: done.added }) } }) });
  }

  // The follow-up list kept in Excel until now.
  async function takeTrack(file) {
    if (!/\.xls[xm]$/i.test(file.name)) return toast('Yalnızca Excel (.xlsx) dosyaları alınır.', { error: true });
    let rows;
    try {
      rows = parseTrackWorkbook(await readWorkbook(new Uint8Array(await file.arrayBuffer()), inflateRaw));
    } catch (err) {
      return toast(err.message || 'Excel dosyası okunamadı.', { error: true });
    }
    if (!rows.length) return toast('Dosyada iş listesi bulunamadı: “İşin durumu” ve “Dosyaların taranması” başlıkları aranıyor.', { error: true, timeout: 8000 });
    const codes = new Set(state.projects.filter((p) => !p.parent).flatMap((p) => [titleFacts(p.name).code, fold(p.name)]).filter(Boolean));
    const here = rows.filter((r) => codes.has(titleFacts(r.name).code || fold(r.name))).length;
    const body = document.createElement('div');
    body.className = 'prj-take';
    body.innerHTML = `<div class="prj-take-list">${PROJECT_STATUSES.map((s) => [s, rows.filter((r) => r.status === s.id).length]).filter(([, n]) => n).map(([s, n]) => `<p><b>${n}</b> ${esc(s.label.toLocaleLowerCase('tr'))}</p>`).join('')}</div>
      <p>${[here && `${here} iş zaten Projeler’de; durumu, işaretleri ve açıklaması listedekiyle tamamlanır.`, rows.length > here && `${rows.length - here} iş yeni eklenir.`].filter(Boolean).join(' ')}</p>
      <p class="hint">Yeni eklenenlerin klasörü sonradan “Klasörden al” ile proje koduna göre kendiliğinden bulunur. Excel dosyası değiştirilmez.</p>`;
    if (!(await modal({ title: `Listede ${rows.length} iş var`, body, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Takibe al', primary: true, value: () => true }] }))) return;
    const before = structuredClone(state.projects);
    const r = await A.run({ type: 'project/track-import', rows });
    if (!r) return;
    setFilter('all');
    customer = '';
    setYear(null);
    onlyLacking = false;
    query = search.value = '';
    drawList();
    rescan();
    toast([r.added && `${r.added} iş eklendi`, r.updated && `${r.updated} iş güncellendi`].filter(Boolean).join(' · '), { timeout: 9000, action: { label: 'Geri al', run: () => A.run({ type: 'project/track-undo', projects: before }) } });
  }

  async function toggleMark(p, place) {
    const old = p.sent[place];
    await A.run({ type: 'project/mark', id: p.id, place, on: !old });
    // A real upload's date and place can be brought back.
    if (old && !old.hand) toast('İşaret kaldırıldı.', { action: { label: 'Geri al', run: () => A.run({ type: 'project/mark', id: p.id, place, on: true, value: old }) } });
  }

  function reportAdded(r, where = sectionOf(tab).path.join(' › ')) {
    if (!r.ok) return toast(r.error, { error: true });
    if (r.added.length) toast(`${r.added.length} öğe ${where} klasörüne kopyalandı.`);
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
    if (tab === OVERVIEW) return toast('Önce bir alt proje ya da Teklif gibi bir bölüm aç.');
    if (tab === 'form') {
      const form = el.contains(target) && target.closest?.('[data-form]')?.dataset.form;
      if (form) return addToForm(project(openId), form, files);
    }
    if (!files.length) return toast('Bırakılan şey bir dosya değil; önce bilgisayara kaydedip öyle ekle.', { error: true });
    const id = openId;
    const perTest = PER_TEST.includes(tab) && project(id).tests.length > 0;
    const place = perTest ? (placeOf(target) ?? (await askPlace(project(id), target))) : null;
    if (perTest && !place) return;
    const where = place ? placeText(place) : undefined;
    // Measurements can be large.
    let copying = null;
    const slow = setTimeout(() => (copying = toast('Dosyalar kopyalanıyor…', { timeout: 3600000 })), 700);
    const r = await api.projects.addFiles(id, place ?? { section: tab }, files);
    clearTimeout(slow);
    copying?.();
    reportAdded(r, where);
  }
  // Dropped beside the boxes: the data of the test under the pointer, or of the
  // only one, needs no question.
  async function askPlace(p, target) {
    const under = el.contains(target) && target.closest?.('[data-test]')?.dataset.test;
    const tests = under ? p.tests.filter((t) => t.id === under) : p.tests;
    const groups = TEST_GROUPS.filter((g) => g.section === tab);
    if (tab === 'data' && tests.length === 1) return { section: tab, testId: tests[0].id, group: groups[0].key };
    const all = tests.flatMap((t) => groups.map((g) => ({ section: tab, testId: t.id, group: g.key })));
    const body = document.createElement('div');
    body.className = 'prj-form-notes';
    body.innerHTML = `<div class="prj-want">${all.map((x, i) => `<label class="prj-check"><input type="radio" name="prj-place" value="${i}" ${i ? '' : 'checked'}><span>${esc(placeText(x))}</span></label>`).join('')}</div>`;
    const i = await modal({ title: 'Nereye eklensin?', body, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Ekle', primary: true, value: () => Number(body.querySelector(':checked').value) }] });
    return i == null ? null : all[i];
  }

  function dragOver(target) {
    const box = placeOf(target) && target.closest('[data-group]');
    for (const x of el.querySelectorAll('.prj-group.over')) if (x !== box) x.classList.remove('over');
    if (box) box.classList.add('over');
  }

  function goBack() {
    const up = project(openId)?.parent ?? null;
    if (up) tab = OVERVIEW;
    onOpen(up);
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
      { label: 'Adını değiştir', icon: 'edit', action: () => (p.parent ? renamePart(p) : renameProject(p)) },
      ...(p.parent ? [] : [{ label: 'Alt proje ekle', icon: 'plus', action: () => newPart(p) }]),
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
          const ok = await confirmModal({ title: p.parent ? 'Alt proje kaldırılsın mı?' : 'Proje listeden kaldırılsın mı?', message: `“${p.name}”${partsOf(p).length ? ' ve alt projeleri' : ''} Xloer’den kaldırılır. Bilgisayarındaki klasörü ve dosyaları silinmez.`, okLabel: 'Listeden kaldır', danger: true });
          if (!ok) return;
          if (openId === p.id) onOpen(p.parent);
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
    const p = project(card?.dataset.id ?? d('part-row') ?? openId);
    if (d('part')) {
      const to = project(d('part'));
      if (d('go')) tab = d('go');
      else if (!to.parent) tab = OVERVIEW;
      else if (tab === OVERVIEW) tab = 'data';
      return to.id === openId ? draw() : onOpen(to.id);
    }
    if (d('tab')) {
      tab = d('tab');
      return draw();
    }
    if (d('kind')) return makeReport(p, d('kind'));
    if (d('mark')) return toggleMark(p, d('mark'));
    if (e.target.closest('.prj-lacking')) return;
    const place = placeOf(e.target);
    const t = p?.tests.find((x) => x.id === d('test'));
    const act = d('p');
    if (d('taken')) return openReport(p, d('taken'));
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
      case 'track-excel':
        return $('#prj-track-file').click();
      case 'part-new':
        return newPart(p);
      case 'phone':
        return phoneDialog({ id: p.id });
      case 'reports':
        return showReports(p, e.target.closest('[data-p]'));
      case 'back':
        return goBack();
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
        return send(topOf(p));
      case 'rename':
        return renamePart(p);
      case 'rename-project':
        return p.parent ? renamePart(p) : renameProject(p);
      case 'risk':
        return fillRisk(p);
      case 'params-usual':
        typeOnce(p.id, d('key'), 'params', onceUsual(p, d('key'), 'params'));
        return saveOnce();
      case 'params-keep': {
        // The test's own values are not part of the usual text.
        const own = paramsText('', p.tests.find((t) => t.id === d('key').split('|')[1])).split('\n');
        const r = await api.projects.saveParams(onceValue(p, d('key'), 'params').split('\n').filter((l) => !l || !own.includes(l)).join('\n').trim());
        if (!r.ok) return toast(r.error, { error: true });
        toast('Standart metin değişti; bundan sonra bütün projelerde bu gelir.');
        const now = onceValue(p, d('key'), 'params');
        await readBlanks();
        typeOnce(p.id, d('key'), 'params', now);
        return saveOnce();
      }
      case 'once-print':
        return printOnce(p);
      case 'blanks':
        return loadBlanks();
      case 'devices-make':
        return makeDeviceList(p.id, true);
      case 'forms-join':
        return joinForms(p);
      case 'mf-send':
        return toMfiles(p);
      case 'mf-forms':
        return formsToMf(p, d('doc'));
      case 'mf-load':
        return loadCard(p);
      case 'mf-show':
        return showCard(p);
      case 'mf-report':
        return reportToMf(p, d('doc'), e.target.closest('[data-p]'));
      case 'open-server': {
        const r = await api.projects.openServer(p.id);
        return r.ok || toast(r.error, { error: true });
      }
      case 'move-part': {
        const r = await api.projects.movePart(p.id);
        toast(r.ok ? 'Klasör RAPOR içine taşındı.' : r.error, { error: !r.ok });
        return rescan();
      }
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
    if (e.target.id === 'prj-lacking') {
      onlyLacking = e.target.checked;
      return drawList();
    }
    if (e.target.id === 'prj-track-file') {
      const file = e.target.files[0];
      e.target.value = '';
      return void (file && takeTrack(file));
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
    if (e.target.dataset.fill) {
      const [key, k] = e.target.dataset.fill.split('~');
      return typeOnce(openId, key, k, e.target.value.trim());
    }
    if (e.target.dataset.engineer != null) return void A.run({ type: 'settings/update', patch: { engineer: e.target.value.trim() } });
    const once = e.target.dataset.once;
    if (once) {
      ticks.set(openId, { ...ticks.get(openId), [once]: e.target.checked });
      return draw();
    }
    const join = e.target.dataset.join;
    if (join) return void (e.target.checked ? leftOut.delete(join) : leftOut.add(join));
    const pick = e.target.dataset.pick;
    if (pick) {
      const rest = project(openId).instruments.filter((x) => x !== pick);
      return A.run({ type: 'project/update', id: openId, patch: { instruments: e.target.checked ? [...rest, pick] : rest } });
    }
    const val = e.target.dataset.val;
    if (val) {
      const [testId, ...rest] = val.split('|');
      const k = rest.join('|');
      const t = project(openId)?.tests.find((x) => x.id === testId);
      const v = e.target.value.trim();
      return t && A.run({ type: 'project/update-test', id: openId, testId, patch: k.startsWith('v:') ? { values: { ...t.values, [k.slice(2)]: v } } : { [k]: v } });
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
    // Esc: from a sub-project to its project, from there to the list.
    back: () => openId && goBack(),
    focusFilter() {
      if (openId) onOpen(null);
      search.focus();
      search.select();
    },
    // null: the tests' own boxes show where to drop.
    dropLabel: () => (openId && PER_TEST.includes(tab) && project(openId).tests.length ? null : openId && sectionOf(tab) ? { title: `${sectionOf(tab).label} dosyalarını bırak`, text: 'Dosyalar projenin klasörüne kopyalanır; asılları yerinde kalır.' } : { title: 'Önce bir proje aç', text: 'Dosyalar açık projenin seçili sekmesine eklenir.' }),
  };
}
