// Finds the projects already on the computer: <root>/<year>/<project>. Only
// names and dates are read; nothing in these folders is opened or changed.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fold } from '../shared/search.js';
import { TEMPLATES_FOLDER, cleanProjectName, codeYear, hasProjectCode, isReportFile, yearIn } from '../shared/projects.js';

// "_": empty folders kept as a pattern.
const SKIP = /^(\$|\.|~|_|system volume information$)/i;
const SECTION = /^(teklif(ler)?|fikstur(ler)?|rapor(lar)?|test(ler)?|foto(lar|graflar)?|data)$/;
// A year, a customer or a month's folder may come before the project's.
const DEPTH = 4;
const MAX_REPORTS = 60;

async function list(dir) {
  try {
    return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !SKIP.test(e.name));
  } catch {
    return [];
  }
}

// A sub-project's own folders, in RAPOR; its data and forms are no reports.
const NOT_REPORTS = /^(test(ler)?|test takip formlari|data|foto(lar|graflar)?|fikstur(ler)?|teklif(ler)?)$/;

const KINDS = {
  rapor: { dir: /^rapor/, loose: /rapor|report|^ar\d\d-/, inParts: true },
  teklif: { dir: /^teklif/, loose: /teklif|^test\d{6}/, inParts: false },
};

// The reports or offers of a project, newest first ('RAPOR\\x.pdf'): from the
// folder of that kind, else from beside its other folders when named as one.
async function findFiles(folder, top, { dir, loose, inParts }) {
  const found = [];
  async function walk(rel, depth) {
    for (const e of await list(path.join(folder, rel))) {
      const file = path.join(rel, e.name);
      if (e.isDirectory()) {
        if (depth < 3 && !(inParts && NOT_REPORTS.test(fold(e.name)))) await walk(file, depth + 1);
      } else if (e.isFile() && isReportFile(e.name)) found.push(file);
    }
  }
  const dirs = top.filter((e) => e.isDirectory() && dir.test(fold(e.name)));
  for (const d of dirs) await walk(d.name, 1);
  // Those of its sub-projects, each in a folder of its own beside them.
  if (inParts) for (const d of top.filter((e) => e.isDirectory() && !dirs.includes(e) && !SECTION.test(fold(e.name)))) {
    for (const e of await list(path.join(folder, d.name))) if (e.isDirectory() && dir.test(fold(e.name))) await walk(path.join(d.name, e.name), 2);
  }
  if (!found.length) found.push(...top.filter((e) => e.isFile() && isReportFile(e.name) && loose.test(fold(e.name))).map((e) => e.name));
  const dated = await Promise.all(found.map(async (file) => ({ file, at: await fsp.stat(path.join(folder, file)).then((s) => s.mtimeMs, () => 0) })));
  return dated.sort((a, b) => b.at - a.at).slice(0, MAX_REPORTS).map((x) => x.file);
}

export const findReports = async (folder) => findFiles(folder, await list(folder), KINDS.rapor);

// [{ folder, name, year, sure, at, reports, offers }]. sure: named with a project code
// or holding a project's folders; else only a folder in a year's folder.
export async function findProjects(root) {
  const found = [];
  // Whether a certain project was found in it. ofYear: dir is a year's folder.
  async function walk(dir, year, depth, ofYear) {
    let any = false;
    for (const e of await list(dir)) {
      if (!e.isDirectory() || e.name === TEMPLATES_FOLDER) continue;
      const folder = path.join(dir, e.name);
      const coded = hasProjectCode(e.name);
      const own = coded ? null : yearIn(e.name);
      const sure = coded || (!/^20\d\d$/.test(e.name) && (await list(folder)).some((x) => x.isDirectory() && SECTION.test(fold(x.name))));
      if (sure || !(depth < DEPTH && (await walk(folder, own ?? year, depth + 1, !!own)))) {
        if (!sure && !ofYear) continue;
        found.push({ folder, name: cleanProjectName(e.name), year: year ?? codeYear(e.name) ?? own, sure });
      }
      any ||= sure || !ofYear;
    }
    return any;
  }
  const rootYear = yearIn(path.basename(root));
  await walk(root, rootYear, 1, !!rootYear);
  // A few at a time, so that a network drive keeps up.
  const queue = [...found];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const st = await fsp.stat(p.folder).catch(() => null);
        p.at = st ? Math.min(st.birthtimeMs || st.mtimeMs, st.mtimeMs) : Date.now();
        p.year ??= new Date(p.at).getFullYear();
        const top = await list(p.folder);
        [p.reports, p.offers] = await Promise.all([findFiles(p.folder, top, KINDS.rapor), findFiles(p.folder, top, KINDS.teklif)]);
      }
    }),
  );
  return found.sort((a, b) => b.year - a.year || a.name.localeCompare(b.name, 'tr', { numeric: true }));
}
