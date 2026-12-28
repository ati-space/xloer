// Copies a project's folder to a shared place (the server, M-Files' drive).
// Only new and changed files go. A file someone else put or changed there is
// overwritten only when the user says so for that file; nothing there is deleted.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { cleanProjectName, folderSafe, hasProjectCode, projectYear, sectionOf, yearIn } from '../shared/projects.js';
import { parseInvoiceTitle } from '../shared/invoices.js';
import { fold } from '../shared/search.js';
import { HIDDEN } from './projects.js';

const SKIP = HIDDEN;
// Network drives keep times less exactly.
const same = (a, b) => Math.abs(a - b) < 2500;

const dirsIn = async (dir) => (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);

// The folder of that year in a place: "2026" or "PROJE TAKİP_2026"; of several,
// the one with the most projects in it.
async function yearFolder(root, names, year) {
  const own = names.filter((n) => yearIn(n) === year && !hasProjectCode(n));
  if (own.includes(String(year))) return String(year);
  const counted = await Promise.all(own.map(async (n) => ({ n, projects: (await dirsIn(path.join(root, n)).catch(() => [])).filter(hasProjectCode).length })));
  return counted.sort((a, b) => b.projects - a.projects)[0]?.n ?? null;
}

// The project's folder there: one that starts with its code, straight in the
// place or in its year's folder; else a new one, named with the code alone.
export async function placeThere(root, project) {
  const year = projectYear(project);
  const read = (dir) =>
    dirsIn(dir).catch(() => {
      throw new Error(`Klasöre ulaşılamadı: ${dir}`);
    });
  // The chosen folder may be one year's; another year's is looked for beside it.
  const rootYear = yearIn(path.basename(root));
  if (rootYear && rootYear !== year) {
    root = path.join(path.dirname(root), path.basename(root).replace(String(rootYear), String(year)));
    await fsp.access(root).catch(() => {
      throw new Error(`${year} yılının klasörü bulunamadı: ${root}`);
    });
  }
  const names = await read(root);
  const ofYear = rootYear ? null : await yearFolder(root, names, year);
  const places = [root, ...(ofYear ? [path.join(root, ofYear)] : [])];
  const { code } = parseInvoiceTitle(project.name);
  const name = folderSafe(project.name);
  for (const place of places) {
    const list = place === root ? names : await read(place);
    const hits = code ? list.filter((n) => cleanProjectName(n).toUpperCase().startsWith(code) && !/\d/.test(cleanProjectName(n)[code.length] ?? '')) : [];
    const hit = list.find((n) => n.toUpperCase() === name.toUpperCase()) ?? hits.find((n) => n.toUpperCase() === code) ?? hits[0];
    if (hits.length > 1 && hit === hits[0] && hit.toUpperCase() !== code && hit.toUpperCase() !== name.toUpperCase()) throw new Error(`${code} koduyla birden fazla klasör var: ${hits.join(', ')}`);
    if (hit) return path.join(place, hit);
  }
  if (!rootYear && !ofYear && names.some((n) => yearIn(n) && !hasProjectCode(n))) throw new Error(`${year} yılının klasörü bulunamadı: ${root}`);
  return path.join(places.at(-1), code || name);
}

// A new project folder there gets the empty folders kept beside it as a
// pattern ("___BOŞ_KLASÖRLER"), like the others made by hand.
async function patternDirs(place) {
  const pattern = (await dirsIn(place)).find((n) => n.startsWith('_') && /bos/.test(fold(n)));
  if (!pattern) return [];
  const out = [];
  async function walk(rel, depth) {
    for (const n of await dirsIn(path.join(place, pattern, rel))) {
      out.push(path.join(rel, n));
      if (depth < 3) await walk(path.join(rel, n), depth + 1);
    }
  }
  await walk('', 1);
  return out;
}

export function hashOf(file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')));
  });
}

const statOf = (file) =>
  fsp.stat(file).catch((err) => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });

// What sending would do. A folder there written another way ("Teklif") is used
// as it is. [{ name, there, size, state }]; name: here, there: its path there.
// state: new, changed (ours, newer here), same, or conflict (someone else's).
async function look(from, to, known) {
  const files = [];
  const dirs = [];
  async function walk(rel, relThere) {
    const there = await fsp.readdir(path.join(to, relThere)).catch(() => []);
    for (const e of await fsp.readdir(path.join(from, rel), { withFileTypes: true })) {
      if (SKIP.test(e.name)) continue;
      const name = path.join(rel, e.name);
      const at = path.join(relThere, there.find((n) => n === e.name) ?? there.find((n) => fold(n) === fold(e.name)) ?? e.name);
      if (e.isDirectory()) {
        dirs.push(at);
        await walk(name, at);
      } else if (e.isFile()) files.push({ name, there: at });
    }
  }
  await walk('', '');
  for (const f of files) {
    try {
      const mine = await fsp.stat(path.join(from, f.name));
      f.size = mine.size;
      f.at = mine.mtimeMs;
      const old = await statOf(path.join(to, f.there));
      if (!old) f.state = 'new';
      else if (old.size === mine.size && (same(old.mtimeMs, mine.mtimeMs) || (await hashOf(path.join(from, f.name))) === (await hashOf(path.join(to, f.there))))) f.state = 'same';
      else if (known[f.name] && same(known[f.name], old.mtimeMs)) f.state = 'changed';
      // Kept as it is there, or put beside it, the last time.
      else if (known[`=${f.name}`] && same(known[`=${f.name}`], mine.mtimeMs)) f.state = 'settled';
      else f.state = 'conflict';
    } catch (err) {
      f.state = 'failed';
      f.error = err.message;
    }
  }
  return { files, dirs };
}

// For the user to look at before anything is copied. offers: the files already
// in the offer folder there which are not this project's own.
export async function planSend(from, to, known = {}) {
  const exists = !!(await statOf(to));
  const { files } = await look(from, to, known);
  const go = files.filter((f) => f.state === 'new' || f.state === 'changed');
  const [offerDir] = sectionOf('teklif').path;
  const isOffer = (f) => fold(f.name.split(path.sep)[0]) === fold(offerDir);
  const there = exists ? (await dirsIn(to)).find((n) => fold(n) === fold(offerDir)) : null;
  const mine = new Set(files.filter(isOffer).map((f) => fold(path.basename(f.there))));
  const offers = there ? (await fsp.readdir(path.join(to, there), { withFileTypes: true })).filter((e) => e.isFile() && !SKIP.test(e.name) && !mine.has(fold(e.name))).map((e) => e.name) : [];
  return {
    exists,
    copy: go.length,
    bytes: go.reduce((n, f) => n + f.size, 0),
    same: files.filter((f) => f.state === 'same').length,
    conflicts: files.filter((f) => f.state === 'conflict').map((f) => f.name),
    newOffers: go.filter(isOffer).map((f) => f.name),
    offers,
  };
}

async function copyBeside(file, target) {
  const { dir, name, ext } = path.parse(target);
  for (let n = 2; n < 1000; n++) {
    const to = path.join(dir, `${name} (${n})${ext}`);
    try {
      return await fsp.copyFile(file, to, fs.constants.COPYFILE_EXCL);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('aynı adda çok fazla dosya var');
}

// known: relative path -> the time of the file as last sent; updated here.
// decide: relative path -> what the user chose for it: 'keep' the one there,
// 'both', 'replace', or 'skip' this time.
// Returns { copied, same, conflicts: [paths], failed: [{ name, error }] }.
export async function sendFolder(from, to, known = {}, decide = {}) {
  const out = { copied: 0, same: 0, conflicts: [], failed: [] };
  if (!(await statOf(to))) {
    await fsp.mkdir(to, { recursive: true });
    for (const d of await patternDirs(path.dirname(to))) await fsp.mkdir(path.join(to, d), { recursive: true });
  }
  const { files, dirs } = await look(from, to, known);
  for (const d of dirs) await fsp.mkdir(path.join(to, d), { recursive: true });
  for (const f of files) {
    const choice = Object.hasOwn(decide, f.name) ? decide[f.name] : null;
    const file = path.join(from, f.name);
    const target = path.join(to, f.there);
    try {
      if (f.state === 'failed') throw new Error(f.error);
      if (f.state === 'settled' || choice === 'skip') continue;
      if (f.state === 'same') out.same++;
      else if (f.state === 'conflict' && choice !== 'replace') {
        if (choice === 'both') {
          await copyBeside(file, target);
          out.copied++;
        }
        if (choice === 'both' || choice === 'keep') known[`=${f.name}`] = f.at;
        else out.conflicts.push(f.name);
        continue;
      } else {
        // One that came there meanwhile is not overwritten.
        await fsp.copyFile(file, target, f.state === 'new' ? fs.constants.COPYFILE_EXCL : 0).catch((err) => {
          if (err.code !== 'EEXIST') throw err;
          out.conflicts.push(f.name);
          f.state = 'conflict';
        });
        if (f.state === 'conflict') continue;
        out.copied++;
      }
      known[f.name] = (await fsp.stat(target)).mtimeMs;
    } catch (err) {
      out.failed.push({ name: f.name, error: err.message });
    }
  }
  return out;
}

// Takes data and photos off this computer once they are on the server: each
// file only after the one there has been read and found the same. inside: the
// folders to clear, relative. remove(file) puts one away.
export async function clearSent(from, to, inside, remove) {
  const out = { count: 0, bytes: 0, kept: [] };
  const { files } = await look(from, to, {});
  for (const f of files.filter((x) => inside.some((d) => x.name.startsWith(d + path.sep)))) {
    const file = path.join(from, f.name);
    try {
      if ((await hashOf(file)) !== (await hashOf(path.join(to, f.there)))) throw new Error('sunucudaki farklı');
      await remove(file);
      out.count++;
      out.bytes += f.size;
    } catch {
      out.kept.push(f.name);
    }
  }
  return out;
}
