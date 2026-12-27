// Copies a project's folder to a shared place (the server, M-Files' drive).
// Only new and changed files go; nothing there is deleted, and a file someone
// else put or changed there is never overwritten, only reported.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { folderSafe, projectYear } from '../shared/projects.js';
import { parseInvoiceTitle } from '../shared/invoices.js';

const SKIP = /^(desktop\.ini|thumbs\.db|~\$.*|\..*)$/i;
// Network drives keep times less exactly.
const same = (a, b) => Math.abs(a - b) < 2500;

const dirsIn = async (dir) => (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);

// The project's folder there: one that starts with its code, straight in the
// place or in its year's folder; else a new one with the project's name.
export async function placeThere(root, project) {
  let names;
  try {
    names = await dirsIn(root);
  } catch {
    throw new Error(`Klasöre ulaşılamadı: ${root}`);
  }
  const year = names.find((n) => n === String(projectYear(project)));
  const places = [root, ...(year ? [path.join(root, year)] : [])];
  const { code } = parseInvoiceTitle(project.name);
  const name = folderSafe(project.name);
  for (const place of places) {
    const list = place === root ? names : await dirsIn(place);
    const hit = list.find((n) => n.toUpperCase() === name.toUpperCase()) ?? (code && list.find((n) => n.toUpperCase().startsWith(code) && !/\d/.test(n[code.length] ?? '')));
    if (hit) return path.join(place, hit);
  }
  return path.join(places.at(-1), name);
}

// known: relative path -> the time of the file as last sent; updated here.
// Returns { copied, same, conflicts: [paths], failed: [{ name, error }] }.
export async function sendFolder(from, to, known = {}) {
  const out = { copied: 0, same: 0, conflicts: [], failed: [] };
  async function walk(rel) {
    await fsp.mkdir(path.join(to, rel), { recursive: true });
    for (const e of await fsp.readdir(path.join(from, rel), { withFileTypes: true })) {
      if (SKIP.test(e.name)) continue;
      const name = path.join(rel, e.name);
      try {
        if (e.isDirectory()) await walk(name);
        if (!e.isFile()) continue;
        const mine = await fsp.stat(path.join(from, name));
        const there = await fsp.stat(path.join(to, name)).catch((err) => {
          if (err.code === 'ENOENT') return null;
          throw err;
        });
        if (there && there.size === mine.size && same(there.mtimeMs, mine.mtimeMs)) out.same++;
        else if (there && !(known[name] && same(known[name], there.mtimeMs))) {
          out.conflicts.push(name);
          continue;
        } else {
          await fsp.copyFile(path.join(from, name), path.join(to, name));
          out.copied++;
        }
        known[name] = (await fsp.stat(path.join(to, name))).mtimeMs;
      } catch (err) {
        out.failed.push({ name, error: err.message });
      }
    }
  }
  await walk('');
  return out;
}
