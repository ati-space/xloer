// What a project already says about itself: its title names the customer, the
// offer and the request; its photos the days of testing. Reports and invoices
// are filled in from these, so that nobody types them again.

import { guessCustomer } from './customers.js';
import { categoryOf, dayText } from './instruments.js';
import { parseInvoiceTitle } from './invoices.js';

const lower = (s) => String(s ?? '').toLocaleLowerCase('tr');

// known: customers' names in use (Faturalar). Else the request number helps:
// "TEST261009ABC01REV1" is for ABC, so "ABC Pil Testi" is ABC's.
export function customerFrom(title, ref = '', known = []) {
  const t = `${lower(title)} `;
  const hit = known.filter((k) => k && t.startsWith(`${lower(k)} `)).sort((a, b) => b.length - a.length)[0];
  if (hit) return hit;
  const first = title.split(/\s+/)[0] ?? '';
  const short = /^TEST\d{6}(\p{L}{2,})\d*/iu.exec(ref)?.[1];
  return short && lower(first).startsWith(lower(short)) ? first : guessCustomer(title);
}

// { code, title, ref, customer } of a project's name.
export function titleFacts(name, known = []) {
  const parts = parseInvoiceTitle(name);
  return { ...parts, customer: customerFrom(parts.title, parts.ref, known) };
}

// Every customer's name in use, on Faturalar and on projects.
export const knownCustomers = (state) => [...new Set([...state.invoices, ...state.projects].map((x) => x.customer).filter(Boolean))];

// Who a project is for: the name typed for it, else the one in its title.
export const projectCustomer = (project, known = []) => project.customer || titleFacts(project.name, known).customer;

// days: ['2026-10-09', '2026-10-12'] or null.
export const daysText = (days) => (!days ? '' : days[0] === days[1] ? dayText(days[0]) : `${dayText(days[0])} – ${dayText(days[1])}`);

// The report's details: what was typed, else what the project says.
export function reportInfo(project, days, known = []) {
  const f = titleFacts(project.name, known);
  const found = { customer: projectCustomer(project, known), orderNo: f.ref || f.code, tested: daysText(days) };
  return { ...project.info, ...Object.fromEntries(Object.entries(found).filter(([k]) => !project.info[k])) };
}

// A project as its report sees it. A sub-project's says the main project's
// name, customer and details, besides its own number and dates. parts: the
// sub-projects whose tests and devices go into the main project's report.
export function forReport(project, projects, parts = []) {
  const main = project.parent && projects.find((p) => p.id === project.parent);
  if (main) {
    const { reportNo: _no, tested: _days, ...shared } = main.info;
    const own = Object.fromEntries(Object.entries(project.info).filter(([, v]) => v));
    return { ...project, name: main.name, customer: main.customer, info: { ...project.info, ...shared, ...own } };
  }
  return {
    ...project,
    tests: [project, ...parts].flatMap((p) => p.tests),
    instruments: [...new Set([project, ...parts].flatMap((p) => p.instruments))],
  };
}

// ---------------------------------------------------------------- invoice

const SHAKERS = ['Sarsıcılar'];
const CHAMBERS = ['İklimlendirme Kabinleri', 'Diğer Test Kabinleri'];
// What is charged by the day; sensors and loggers are not.
export const isMachine = (i) => [...SHAKERS, ...CHAMBERS].includes(categoryOf(i));

function machinesFor(test, instruments) {
  const name = lower(`${test.name} ${test.nameEn}`);
  if (/düşme|drop/.test(name)) return [];
  const kinds = /titreşim|vibration|mekanik şok|mechanical shock/.test(name) ? SHAKERS : CHAMBERS;
  return instruments.filter((i) => kinds.includes(categoryOf(i)));
}

// A device's name on invoices: the one chosen for it (Cihazlar), else the test
// system it is by name or force ("ES-70…" is "70kN Sarsıcı"), else its own.
export function systemName(i, devices) {
  if (i.system) return i.system;
  const own = lower(`${i.name} ${i.brand}`);
  const found = devices.filter(({ name }) => {
    const kn = /(\d+)\s*kn/i.exec(name)?.[1];
    if (kn) return SHAKERS.includes(categoryOf(i)) && new RegExp(`(^|\\D)${kn}(\\D|$)`).test(i.brand);
    return own.includes(lower(name));
  });
  return found.length === 1 ? found[0].name : [i.name || i.nameEn, i.brand].filter(Boolean).join(' ');
}

// Rows for Faturalar: each test on each of its machines, with its days.
// days: { all: [first, last], tests: { <id>: [first, last] } }.
export function invoiceRows(project, { instruments, devices, testTypes }, days) {
  const used = project.instruments.map((id) => instruments.find((i) => i.id === id)).filter(Boolean);
  const rows = [];
  for (const t of project.tests) {
    const machines = machinesFor(t, used).map((i) => systemName(i, devices));
    const [start, end] = days?.tests[t.id] ?? days?.all ?? [null, null];
    for (const device of machines.length ? machines : ['']) {
      const usual = devices.find((d) => d.name === device)?.test;
      const test = testTypes.find((x) => lower(x) === lower(t.name)) ?? (usual || t.name);
      const row = { test, device, start, end };
      if (!rows.some((r) => JSON.stringify(r) === JSON.stringify(row))) rows.push(row);
    }
  }
  return rows;
}
