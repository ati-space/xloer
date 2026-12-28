// "Pano" of Projeler: projects per year, who they are for, what was tested and
// how many have a report. It follows the filters above it; a click on a year
// or a customer sets that filter.

import { esc } from './ui.js';
import { chartTips, ticks } from './chart-tips.js';
import { byCustomer, byKind, byYear, projectSummary } from '../../shared/project-stats.js';
import { customerKey } from '../../shared/customers.js';

const FIRST = 10;

export function createProjectsDash(el, { onYear, onCustomer }) {
  let last = null;
  let tips = {};
  let allCustomers = false;
  el.innerHTML = '<div class="dash-body scroll"></div><div class="viz-tip" role="tooltip" hidden></div>';
  const body = el.querySelector('.dash-body');
  const tip = el.querySelector('.viz-tip');

  const lines = (x) => [`${x.reported} projenin raporu var`, ...(x.active ? [`${x.active} proje sürüyor`] : [])];

  function yearsHtml(years, year) {
    const scale = ticks(Math.max(...years.map((y) => y.projects)), 1);
    const top = scale.at(-1) || 1;
    const peak = years.reduce((a, b) => (b.projects > a.projects ? b : a));
    const grid = scale.map((v) => `<div class="col-grid" style="bottom:${(v / top) * 100}%"><span>${v}</span></div>`).join('');
    const cols = years
      .map((y) => {
        const on = y.year === year;
        tips[`y${y.year}`] = { value: `${y.projects} proje`, lines: [String(y.year), ...lines(y)] };
        const value = y.projects && (on || years.length <= 12 || (!year && y === peak));
        return `<button type="button" class="col${on ? ' on' : ''}${year && !on ? ' dim' : ''}" data-year="${y.year}" data-tip="y${y.year}" aria-pressed="${on}" aria-label="${y.year}: ${y.projects} proje">
          <span class="col-bar" style="height:${(y.projects / top) * 100}%">${value ? `<span class="col-value">${y.projects}</span>` : ''}</span>
          <span class="col-label">${y.year}</span></button>`;
      })
      .join('');
    const rows = [...years]
      .reverse()
      .map((y) => `<tr data-year="${y.year}" class="${y.year === year ? 'on' : ''}${y.projects ? '' : ' quiet'}" tabindex="0"><td>${y.year}</td><td class="num">${y.projects || '–'}</td><td class="num">${y.customers || '–'}</td><td class="num">${y.reported || '–'}</td><td class="num">${y.active || '–'}</td></tr>`)
      .join('');
    return `<div class="col-chart" style="--cols:${years.length}"><div class="col-plot">${grid}<div class="col-row">${cols}</div></div></div>
      <table class="dash-table"><thead><tr><th>Yıl</th><th class="num">Proje</th><th class="num">Müşteri</th><th class="num">Raporu olan</th><th class="num">Süren</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  // list: [{ key, name, projects, … }], biggest first.
  function barsHtml(list, { id, pick = null, shown = list }) {
    const max = Math.max(...list.map((x) => x.projects), 1);
    return `<div class="hbar-list">${shown
      .map((x, i) => {
        tips[`${id}${i}`] = { value: `${x.projects} proje`, lines: [x.name, ...lines(x)] };
        const on = pick === x.key;
        const attrs = pick == null ? 'tabindex="0"' : `data-customer="${esc(x.key)}" aria-pressed="${on}"`;
        const tag = pick == null ? 'div' : 'button type="button"';
        return `<${tag} class="hbar${on ? ' on' : ''}${pick && !on ? ' dim' : ''}" ${attrs} data-tip="${id}${i}" aria-label="${esc(`${x.name}: ${x.projects} proje`)}">
          <span class="hbar-head"><span class="hbar-name" title="${esc(x.name)}">${esc(x.name)}</span><span class="hbar-value">${x.projects} proje</span></span>
          <span class="hbar-bar" style="width:${(x.projects / max) * 100}%"></span></${tag.split(' ')[0]}>`;
      })
      .join('')}</div>`;
  }

  // items: what the filters above leave, but for the year and customer, which
  // are marked in the charts instead.
  function render(next = last) {
    last = next;
    const { items, year, customer, yearOf } = next;
    tip.hidden = true;
    tips = {};
    const ofYear = (x) => !year || yearOf(x.project) === year;
    const ofCustomer = (x) => !customer || customerKey(x.customer) === customer;
    const shown = items.filter((x) => ofYear(x) && ofCustomer(x));
    if (!shown.length) {
      body.innerHTML = `<p class="empty">${next.empty}</p>`;
      return;
    }
    const s = projectSummary(shown);
    const customers = byCustomer(items.filter(ofYear));
    const kinds = byKind(shown);
    const period = year ? String(year) : 'Tüm yıllar';
    const who = customers.find((c) => c.key === customer)?.name;
    const label = [period, who].filter(Boolean).join(' · ');
    const some = allCustomers ? customers : customers.filter((c, i) => i < FIRST || c.key === customer);
    const kpi = (name, value, hero = '') => `<div class="kpi${hero}"><span class="kpi-label">${esc(name)}</span><b class="kpi-value">${value}</b></div>`;
    body.innerHTML = `
      <section class="dash-kpis" aria-label="${esc(label)} özeti">${kpi(`Proje · ${label}`, s.projects, ' hero')}${kpi('Müşteri', s.customers)}${kpi('Raporu olan', s.reported)}${kpi('Raporu olmayan', s.projects - s.reported)}</section>
      <div class="dash-grid">
        <section class="dash-card"><h3>Yıllara göre projeler${who ? ` · ${esc(who)}` : ''}</h3>
          <p class="dash-sub">Bir yıla tıklayın: sayılar, müşteriler ve test türleri o yılın olur.</p>${yearsHtml(byYear(items.filter(ofCustomer)), year)}</section>
        <div class="dash-side">
          <section class="dash-card"><h3>Müşteriler · ${esc(period)}</h3><p class="dash-sub">Proje sayısına göre. Birine tıklayın: yalnız onun projeleri sayılır.</p>
            ${barsHtml(customers, { id: 'c', pick: customer, shown: some })}
            ${customers.length > FIRST ? `<button type="button" class="link-btn hbar-more" data-all>${allCustomers ? `İlk ${FIRST} müşteri` : `Tüm müşteriler (${customers.length})`}</button>` : ''}</section>
          <section class="dash-card"><h3>Test türleri · ${esc(label)}</h3><p class="dash-sub">Proje adından ve testlerinden okunur; birkaç tür test yapılan proje her türde sayılır.</p>${barsHtml(kinds, { id: 'k' })}</section>
        </div>
      </div>`;
  }

  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-year], [data-customer], [data-all]');
    if (!t) return;
    if (t.dataset.year) onYear(Number(t.dataset.year));
    else if (t.dataset.customer) onCustomer(t.dataset.customer);
    else {
      allCustomers = !allCustomers;
      render();
    }
  });
  el.addEventListener('keydown', (e) => {
    const row = e.target.closest('tr[data-year]');
    if (!row || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onYear(Number(row.dataset.year));
  });
  chartTips(el, tip, body, (key) => tips[key]);

  return { render };
}
