// Project folders on disk: making them, copying files in and listing them.
// Nothing here deletes, moves or overwrites a file.

import { constants, existsSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { FORMS, PROJECT_SECTIONS, REPORT_KINDS, TEMPLATE_PARTS, TEST_GROUPS, TEXTS_FILE, folderSafe, groupOf, isYearPlace, sectionOf, sectionsOf } from '../shared/projects.js';

// Windows' own files in a folder; not the user's.
// Word and Excel leave their own "~WRL3633.tmp" behind when they break off.
export const HIDDEN = /^(desktop\.ini|thumbs\.db|~\$.*|~.*\.tmp|\..*)$/i;

async function isDir(dir) {
  try {
    return (await fsp.stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

// A section's folder, or with a test (and group) the test's own in it.
export function sectionDir(folder, key, test = null, group = null) {
  const section = sectionOf(key);
  if (!section) throw new Error('Bilinmeyen proje bölümü');
  let dir = path.join(folder, ...section.path);
  // Until 28.12.2026 the forms had a folder beside TEST; one there stays in use.
  if (key === 'form' && existsSync(path.join(folder, section.path.at(-1)))) dir = path.join(folder, section.path.at(-1));
  if (!test) return dir;
  const g = group ? groupOf(group) : { section: key, path: [] };
  if (g?.section !== key || folderSafe(test.folder) !== test.folder || !test.folder) throw new Error('Bilinmeyen test bölümü');
  return path.join(dir, test.folder, ...g.path);
}

// Makes a test's folders in TEST/DATA and TEST/FOTO and returns their name.
// One already there is taken over (a test removed and added again), unless
// another test of the project uses it.
export async function createTestFolders(folder, title, tests) {
  const base = folderSafe(title).slice(0, 60).trim().toLocaleUpperCase('tr');
  if (!base) throw new Error('Test başlığı boş olamaz');
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  const used = new Set(tests.map((t) => t.folder.toLocaleUpperCase('tr')));
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
  for (const g of TEST_GROUPS) await fsp.mkdir(sectionDir(folder, g.section, { folder: name }, g.key), { recursive: true });
  return name;
}

// Where sub-projects are kept: in the project's RAPOR, so that the project's own
// folders stay the same few in every project.
const partsDir = (folder) => sectionDir(folder, 'rapor');

// Makes a sub-project's folder: <project>/RAPOR/<TİTREŞİM>, with its own TEST,
// RAPOR and forms. As with tests, one already there is taken over unless
// another sub-project uses it.
export async function createPartFolder(folder, title, parts) {
  const base = folderSafe(title).slice(0, 60).trim().toLocaleUpperCase('tr');
  if (!base) throw new Error('Alt proje adı boş olamaz');
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  const used = new Set(parts.map((p) => path.basename(p.folder).toLocaleUpperCase('tr')));
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
  const dir = path.join(partsDir(folder), name);
  for (const s of sectionsOf({ parent: true })) if (!s.optional) await fsp.mkdir(sectionDir(dir, s.key), { recursive: true });
  return dir;
}

// One made before 28.12.2026 lies beside the project's own folders.
export const partMisplaced = (folder, part) => path.dirname(part).toLowerCase() === path.resolve(folder).toLowerCase();

// Moves it into RAPOR, whole; its new place. Never over one already there.
export async function movePartFolder(folder, part) {
  if (!partMisplaced(folder, part)) return part;
  const target = path.join(partsDir(folder), path.basename(part));
  if (await isDir(target)) throw new Error(`RAPOR içinde “${path.basename(part)}” adında bir klasör zaten var`);
  await fsp.mkdir(partsDir(folder), { recursive: true });
  await fsp.rename(part, target).catch((err) => {
    throw ['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? new Error('Klasör taşınamadı; içinden açık bir dosya varsa kapatıp tekrar dene') : err;
  });
  return target;
}

// Gives the project's folder its new name, where it is; its new path. Never
// over another one.
export async function renameProjectFolder(folder, name) {
  if (!folderSafe(name)) throw new Error('Proje adı boş olamaz');
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  const target = path.join(path.dirname(folder), folderSafe(name));
  if (target === path.resolve(folder)) return folder;
  if (target.toLowerCase() !== path.resolve(folder).toLowerCase() && existsSync(target)) throw new Error(`Bu konumda “${folderSafe(name)}” adında bir klasör zaten var.`);
  await fsp.rename(folder, target).catch((err) => {
    throw ['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? new Error('Klasörün adı değiştirilemedi; projeden açık bir dosya ya da klasör penceresi varsa kapatıp tekrar dene') : err;
  });
  return target;
}

// Makes the project's folder, named after it, with its subfolders under root.
export async function createProjectFolder(root, name) {
  if (!folderSafe(name)) throw new Error('Proje adı boş olamaz');
  // A new year's folder is made with its first project.
  if (typeof root === 'string' && path.isAbsolute(root) && isYearPlace(root) && !(await isDir(root)) && (await isDir(path.dirname(root)))) await fsp.mkdir(root);
  if (typeof root !== 'string' || !path.isAbsolute(root) || !(await isDir(root))) throw new Error('Projelerin açılacağı klasör bulunamadı. Başka bir konum seç.');
  const folder = path.join(root, folderSafe(name));
  // Not recursive: an existing folder is an error, never taken over.
  await fsp.mkdir(folder).catch((err) => {
    throw err.code === 'EEXIST' ? new Error(`Bu konumda “${folderSafe(name)}” adında bir klasör zaten var.`) : err;
  });
  await ensureSections(folder);
  return { folder };
}

async function ensureSections(folder) {
  for (const s of PROJECT_SECTIONS) if (!s.optional) await fsp.mkdir(sectionDir(folder, s.key), { recursive: true });
}

async function listDir(dir) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = await Promise.all(
    entries
      .filter((e) => !HIDDEN.test(e.name) && (e.isFile() || e.isDirectory()))
      .map(async (e) => {
        try {
          const st = await fsp.stat(path.join(dir, e.name));
          return { name: e.name, dir: e.isDirectory(), size: e.isDirectory() ? null : st.size, at: st.mtimeMs };
        } catch {
          return null;
        }
      }),
  );
  return files.filter(Boolean).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'tr', { numeric: true }));
}

export const listForms = (folder) => listDir(sectionDir(folder, 'form'));

// { exists, sections: { teklif: [{ name, dir, size, at }], … }, tests: { <id>: { veri: […], … } } }
// A test's files are under tests, what lies loose in DATA and FOTO under
// sections. parts: the folders of its sub-projects, not listed with its reports.
export async function scanProject(folder, tests = [], parts = []) {
  const exists = await isDir(folder);
  const sections = {};
  const own = new Set(tests.map((t) => t.folder));
  const inReports = new Set(parts.filter((d) => path.dirname(d) === sectionDir(folder, 'rapor')).map((d) => path.basename(d)));
  for (const s of PROJECT_SECTIONS) {
    const files = exists ? await listDir(sectionDir(folder, s.key)) : [];
    sections[s.key] = s.key === 'data' || s.key === 'foto' ? files.filter((f) => !(f.dir && own.has(f.name))) : s.key === 'rapor' ? files.filter((f) => !(f.dir && inReports.has(f.name))) : files;
  }
  const out = {};
  for (const t of tests) {
    out[t.id] = {};
    for (const g of TEST_GROUPS) {
      // The other groups' folders lie in the test's own.
      const inner = new Set(TEST_GROUPS.filter((x) => x.section === g.section && !g.path.length).map((x) => x.path[0]));
      out[t.id][g.key] = exists ? (await listDir(sectionDir(folder, g.section, t, g.key))).filter((f) => !(f.dir && inner.has(f.name))) : [];
    }
  }
  return { exists, sections, tests: out };
}

// Copies files into a section; one with a name already there becomes "name (2).ext".
// A folder is copied whole. Of a folder of photos only the files are taken, as
// the report looks for them side by side.
export async function addFiles(folder, key, files, test = null, group = null) {
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  return copyFiles(sectionDir(folder, key, test, group), files, { folders: key === 'foto' ? 'files' : 'whole' });
}

// Scanned pages or files of a test follow-up form, named after the form.
function formTarget(folder, key) {
  const form = FORMS.find((f) => f.key === key);
  if (!form) throw new Error('Bilinmeyen form');
  return { dir: sectionDir(folder, 'form'), name: form.file };
}
export async function writeForm(folder, key, bytes) {
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  const { dir, name } = formTarget(folder, key);
  await fsp.mkdir(dir, { recursive: true });
  return writeNew(dir, `${name}.pdf`, bytes);
}
export async function addForms(folder, key, files) {
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  const { dir, name } = formTarget(folder, key);
  return copyFiles(dir, files, { as: name });
}

// as: the name they get, in place of their own. folders: 'whole', 'files' (only
// what is in them) or null, refused. added: files and folders, by name.
async function copyFiles(dir, files, { as = null, folders = null } = {}) {
  await fsp.mkdir(dir, { recursive: true });
  const added = [];
  const failed = [];
  const add = async (file) => {
    try {
      const isFolder = (await fsp.stat(file)).isDirectory();
      if (isFolder && !folders) throw new Error('klasör eklenemez');
      if (isFolder && within(file, dir)) throw new Error('projenin kendi klasörü buraya eklenemez');
      if (isFolder && folders === 'files') {
        const inside = (await fsp.readdir(file, { withFileTypes: true })).filter((e) => !HIDDEN.test(e.name));
        inside.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
        if (!inside.length) throw new Error('klasör boş');
        for (const e of inside) await add(path.join(file, e.name));
      } else added.push(isFolder ? await copyFolder(dir, file) : await copyInto(dir, file, as));
    } catch (err) {
      failed.push({ name: path.basename(String(file)), error: whyNot(err) });
    }
  };
  for (const file of files) await add(file);
  return { added, failed };
}

const within = (outer, inner) => {
  const r = path.relative(path.resolve(outer), path.resolve(inner));
  return !r || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r));
};
const NOT_COPIED = {
  EBUSY: 'başka bir programda açık; kapatıp tekrar dene',
  EPERM: 'Windows izin vermedi; başka bir programda açık olabilir',
  EACCES: 'Windows izin vermedi; başka bir programda açık olabilir',
  ENOENT: 'dosya bulunamadı',
  ENOSPC: 'diskte yer kalmadı',
};
const whyNot = (err) => (NOT_COPIED[err.code] ? `${NOT_COPIED[err.code]} [${err.code}]` : err.message);

// Whole or not at all: what a stopped copy left is only what was made here.
async function copyFolder(dir, from) {
  const name = await freeName(dir, path.basename(from), (target) => fsp.mkdir(target), true);
  const to = path.join(dir, name);
  try {
    await fsp.cp(from, to, { recursive: true });
  } catch (err) {
    await fsp.rm(to, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
  return name;
}

const copyInto = (dir, file, as) => freeName(dir, as ? as + path.extname(file) : path.basename(file), (target) => fsp.copyFile(file, target, constants.COPYFILE_EXCL));

// Writes a new file, as "name (2).ext" when the name is taken; its name.
export const writeNew = (dir, name, bytes) => freeName(dir, name, (target) => fsp.writeFile(target, bytes, { flag: 'wx' }));

// whole: a folder, whose name has no extension.
async function freeName(dir, file, write, whole = false) {
  const { name, ext } = whole ? { name: file, ext: '' } : path.parse(file);
  for (let n = 1; n < 1000; n++) {
    const target = `${name}${n > 1 ? ` (${n})` : ''}${ext}`;
    try {
      await write(path.join(dir, target));
      return target;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('aynı adda çok fazla dosya var');
}

// The full path of a file listed in a section; refuses anything outside it.
export const sectionFile = (folder, key, name, test = null, group = null) => fileIn(sectionDir(folder, key, test, group), name);

function fileIn(dir, name) {
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/]/.test(name)) throw new Error('Geçersiz dosya adı');
  return path.join(dir, name);
}

// ---------------------------------------------------------------- report templates

export function templateDir(root, kind, part) {
  const k = REPORT_KINDS.find((x) => x.id === kind);
  const p = TEMPLATE_PARTS.find((x) => x.key === part);
  if (!k || !p) throw new Error('Bilinmeyen rapor türü');
  return path.join(root, k.folder, p.folder);
}

export const templateFile = (root, kind, part, name) => fileIn(templateDir(root, kind, part), name);

// { akredite: { sablon: [files], ornek: [files] }, … }
export async function scanTemplates(root) {
  const out = {};
  for (const k of REPORT_KINDS) {
    out[k.id] = {};
    for (const p of TEMPLATE_PARTS) out[k.id][p.key] = root ? await listDir(templateDir(root, k.id, p.key)) : [];
  }
  return out;
}

// The newest Word template of a kind, or null. Word's old .doc cannot be filled in.
export async function newestTemplate(root, kind) {
  const files = root ? await listDir(templateDir(root, kind, 'sablon')) : [];
  const docx = files.filter((f) => !f.dir && /\.(docx|dotx)$/i.test(f.name)).sort((a, b) => b.at - a.at)[0];
  return docx ? templateFile(root, kind, 'sablon', docx.name) : null;
}

const text = (v) => (typeof v === 'string' ? v.trim() : '');

// The usual texts: { disclaimer: { tr, en }, tests: [{ name, nameEn, standard,
// duration, procedure, procedureEn, pass, passEn, fail, failEn }] }.
export async function readTexts(root, name = TEXTS_FILE) {
  let raw;
  try {
    raw = await fsp.readFile(path.join(root, name), 'utf8');
  } catch {
    return { disclaimer: {}, tests: [] };
  }
  let data;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`“${name}” okunamadı; dosyanın yazımı bozuk.`);
  }
  const keys = ['name', 'nameEn', 'standard', 'duration', 'procedure', 'procedureEn', 'pass', 'passEn', 'fail', 'failEn'];
  const tests = (Array.isArray(data?.tests) ? data.tests : []).map((t) => Object.fromEntries(keys.map((k) => [k, text(t?.[k])]))).filter((t) => t.name);
  return { disclaimer: { tr: text(data?.disclaimer?.tr), en: text(data?.disclaimer?.en) }, tests };
}

// Adds the texts of a file to those in use. A test already there keeps its own.
export async function addTexts(root, file) {
  const fresh = await readTexts(path.dirname(file), path.basename(file));
  if (!fresh.tests.length) throw new Error('Bu dosyada test metni bulunamadı');
  if (!root || !path.isAbsolute(root) || !(await isDir(path.dirname(root)))) throw new Error('Şablon klasörü bulunamadı. Ayarlar › Projeler’den bir klasör seç.');
  const old = await readTexts(root);
  const same = (a, b) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');
  const added = fresh.tests.filter((t) => !old.tests.some((x) => same(x.name, t.name)));
  const next = { disclaimer: { tr: old.disclaimer.tr || fresh.disclaimer.tr, en: old.disclaimer.en || fresh.disclaimer.en }, tests: [...old.tests, ...added] };
  await fsp.mkdir(root, { recursive: true });
  const target = path.join(root, TEXTS_FILE);
  // Whole or not at all.
  await fsp.writeFile(`${target}.yeni`, JSON.stringify(next, null, 2));
  await fsp.rename(`${target}.yeni`, target);
  return { added: added.map((t) => t.name), kept: old.tests.length };
}

// The templates folder is made on first use, but only in a place that exists.
export async function makeTemplateDir(root, kind, part) {
  if (!root || !path.isAbsolute(root) || !(await isDir(path.dirname(root)))) throw new Error('Şablon klasörü bulunamadı. Ayarlar › Projeler’den bir klasör seç.');
  const dir = templateDir(root, kind, part);
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

export const addTemplates = async (root, kind, part, files) => copyFiles(await makeTemplateDir(root, kind, part), files);
