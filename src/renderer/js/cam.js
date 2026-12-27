// Motion in the main window. The screens draw themselves anew on every change,
// so nothing moves by itself there; here only a change of place moves: another
// section, project or tab fades in, and the pill of a choice slides over.

const still = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const app = document.getElementById('app');
const PANES = '.pane-list, .inv-pane, .prj-pane, .ins-pane';

const pane = () => [...app.querySelectorAll(PANES)].find((x) => x.offsetParent && getComputedStyle(x).visibility !== 'hidden');
// The part of a pane that is on show: a project, or the list of them.
const face = (p) => [...p.querySelectorAll('.prj-list, .prj-one')].find((x) => x.offsetParent) ?? p;

// Where the window is: the section, what is open in it, and its tab.
function place() {
  const p = pane();
  if (!p) return null;
  const f = face(p);
  const tab = f.querySelector('[role="tab"][aria-selected="true"]')?.innerText.replace(/[\d\s]+$/, '') ?? '';
  const open = f.classList.contains('prj-one') ? p.dataset.open : p.classList.contains('pane-list') ? f.querySelector('.list-title')?.innerText : '';
  return { pane: p, face: f, open: open ?? '', tab, look: f.querySelector('[data-look][aria-checked="true"]')?.dataset.look ?? f.querySelector('[data-tab][aria-checked="true"]')?.dataset.tab };
}

const rise = (el, by = 10) => el.animate([{ opacity: 0, transform: `translateY(${by}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });

// Each group's chosen button as last seen: group -> its place in the group.
const pills = new Map();
const GROUPS = [['.rail', '.rail-btn.active'], ['.seg', '[aria-checked="true"], [aria-selected="true"]']];
function slide() {
  const seen = new Set();
  for (const [groups, chosen] of GROUPS) {
    for (const g of document.querySelectorAll(groups)) {
      const b = g.offsetParent && g.querySelector(chosen);
      if (!b) continue;
      const key = `${g.id || g.getAttribute('aria-label') || g.className}`;
      const now = { what: b.dataset.rail ?? b.dataset.tab ?? b.dataset.filter ?? b.dataset.look ?? b.innerText, x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth };
      const was = pills.get(key);
      seen.add(key);
      pills.set(key, now);
      if (!was || was.what === now.what || still.matches) continue;
      b.animate([{ transform: `translate(${was.x + was.w / 2 - now.x - now.w / 2}px, ${was.y - now.y}px) scaleX(${was.w / now.w})` }, { transform: 'none' }], { duration: 420, easing: EASE, pseudoElement: '::before' });
    }
  }
  for (const k of pills.keys()) if (!seen.has(k)) pills.delete(k);
}

let last = null;
function look() {
  const now = place();
  if (now && last && !still.matches) {
    if (now.face !== last.face || now.open !== last.open) rise(now.face);
    else if (now.tab !== last.tab || now.look !== last.look) {
      const body = [...now.face.querySelectorAll('.inv-body, .dash')].find((x) => x.offsetParent);
      if (body) rise(body, 6);
    }
  }
  if (now) last = now;
  slide();
}
// Before the changed screen is painted, so it never shows twice.
let due = false;
new MutationObserver(() => {
  if (due) return;
  due = true;
  requestAnimationFrame(() => {
    due = false;
    look();
  });
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-checked', 'aria-selected', 'hidden'] });

// Dialogs and menus go at once in ui.js; what is seen leaves softly.
new MutationObserver((list) => {
  if (still.matches) return;
  for (const { removedNodes } of list) {
    for (const el of removedNodes) {
      if (!(el instanceof HTMLElement) || !el.matches('.modal-back, .menu') || el.classList.contains('cam-leaving')) continue;
      const ghost = el.cloneNode(true);
      ghost.classList.add('cam-leaving');
      ghost.inert = true;
      ghost.setAttribute('aria-hidden', 'true');
      for (const x of ghost.querySelectorAll('[id], [data-key]')) for (const a of ['id', 'data-key']) x.removeAttribute(a);
      const boxes = [el, ...el.querySelectorAll('input, textarea, select')];
      [ghost, ...ghost.querySelectorAll('input, textarea, select')].forEach((x, n) => 'value' in x && x.type !== 'file' && (x.value = boxes[n].value));
      document.body.append(ghost);
      ghost.querySelector('.modal')?.animate([{ transform: 'none' }, { transform: 'scale(0.98)' }], { duration: 180, easing: 'ease-in' });
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
      // By the clock: an animation stands still while the window is covered.
      setTimeout(() => ghost.remove(), 170);
    }
  }
}).observe(document.body, { childList: true });
