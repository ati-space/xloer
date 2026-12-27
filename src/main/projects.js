// Project folders on disk: making them, copying files in and listing them.
// Nothing here deletes, moves or overwrites a file.

import { constants } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { FORMS, PROJECT_SECTIONS, REPORT_KINDS, TEMPLATE_PARTS, TEST_GROUPS, TEXTS_FILE, folderSafe, groupOf, isYearPlace, sectionOf } from '../shared/projects.js';

// Windows' own files in a folder; not the user's.
const HIDDEN = /^(desktop\.ini|thumbs\.db|~\$.*|\..*)$/i;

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
  const dir = path.join(folder, ...section.path);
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
  for (const s of PROJECT_SECTIONS) await fsp.mkdir(sectionDir(folder, s.key), { recursive: true });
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

// { exists, sections: { teklif: [{ name, dir, size, at }], … }, tests: { <id>: { veri: […], … } } }
// A test's files are under tests, what lies loose in DATA and FOTO under sections.
export async function scanProject(folder, tests = []) {
  const exists = await isDir(folder);
  const sections = {};
  const own = new Set(tests.map((t) => t.folder));
  for (const s of PROJECT_SECTIONS) {
    const files = exists ? await listDir(sectionDir(folder, s.key)) : [];
    sections[s.key] = s.key === 'data' || s.key === 'foto' ? files.filter((f) => !(f.dir && own.has(f.name))) : files;
  }
  const out = {};
  for (const t of tests) {
    out[t.id] = {};
    for (const g of TEST_GROUPS) out[t.id][g.key] = exists ? (await listDir(sectionDir(folder, g.section, t, g.key))).filter((f) => !f.dir) : [];
  }
  return { exists, sections, tests: out };
}

// Copies files into a section; one with a name already there becomes "name (2).ext".
export async function addFiles(folder, key, files, test = null, group = null) {
  if (!(await isDir(folder))) throw new Error('Proje klasörü bulunamadı');
  return copyFiles(sectionDir(folder, key, test, group), files);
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
  return copyFiles(dir, files, name);
}

// as: the name they get, in place of their own.
async function copyFiles(dir, files, as = null) {
  await fsp.mkdir(dir, { recursive: true });
  const added = [];
  const failed = [];
  for (const file of files) {
    try {
      if (!(await fsp.stat(file)).isFile()) throw new Error('klasör eklenemez');
      added.push(await copyInto(dir, file, as));
    } catch (err) {
      failed.push({ name: path.basename(String(file)), error: err.message });
    }
  }
  return { added, failed };
}

const copyInto = (dir, file, as) => freeName(dir, as ? as + path.extname(file) : path.basename(file), (target) => fsp.copyFile(file, target, constants.COPYFILE_EXCL));

// Writes a new file, as "name (2).ext" when the name is taken; its name.
export const writeNew = (dir, name, bytes) => freeName(dir, name, (target) => fsp.writeFile(target, bytes, { flag: 'wx' }));

async function freeName(dir, file, write) {
  const { name, ext } = path.parse(file);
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
export async function readTexts(root) {
  let raw;
  try {
    raw = await fsp.readFile(path.join(root, TEXTS_FILE), 'utf8');
  } catch {
    return { disclaimer: {}, tests: [] };
  }
  let data;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`“${TEXTS_FILE}” okunamadı; dosyanın yazımı bozuk.`);
  }
  const keys = ['name', 'nameEn', 'standard', 'duration', 'procedure', 'procedureEn', 'pass', 'passEn', 'fail', 'failEn'];
  const tests = (Array.isArray(data?.tests) ? data.tests : []).map((t) => Object.fromEntries(keys.map((k) => [k, text(t?.[k])]))).filter((t) => t.name);
  return { disclaimer: { tr: text(data?.disclaimer?.tr), en: text(data?.disclaimer?.en) }, tests };
}

// The templates folder is made on first use, but only in a place that exists.
export async function makeTemplateDir(root, kind, part) {
  if (!root || !path.isAbsolute(root) || !(await isDir(path.dirname(root)))) throw new Error('Şablon klasörü bulunamadı. Ayarlar › Projeler’den bir klasör seç.');
  const dir = templateDir(root, kind, part);
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

export const addTemplates = async (root, kind, part, files) => copyFiles(await makeTemplateDir(root, kind, part), files);
