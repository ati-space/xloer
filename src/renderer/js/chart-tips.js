// One tooltip for every mark of a dashboard: value first, then what it is.
// Marks carry data-tip; get(key) replies { value, lines }.
export function chartTips(el, tip, body, get) {
  function show(target) {
    const data = target && get(target.dataset.tip);
    if (!data) return (tip.hidden = true);
    tip.replaceChildren();
    const value = document.createElement('b');
    value.textContent = data.value;
    tip.append(value);
    for (const line of data.lines) {
      const span = document.createElement('span');
      span.textContent = line;
      tip.append(span);
    }
    tip.hidden = false;
    const box = el.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const mark = target.querySelector('.col-bar, .hbar-bar') ?? target;
    const m = mark.getBoundingClientRect();
    const x = Math.min(Math.max(8, (target.matches('.col') ? r.left + r.width / 2 : m.right) - box.left - tip.offsetWidth / 2), box.width - tip.offsetWidth - 8);
    const y = (target.matches('.col') ? m.top : r.top) - box.top - tip.offsetHeight - 8;
    tip.style.transform = `translate(${x}px, ${Math.max(4, y)}px)`;
  }
  el.addEventListener('pointerover', (e) => show(e.target.closest('[data-tip]')));
  el.addEventListener('pointerleave', () => (tip.hidden = true));
  el.addEventListener('focusin', (e) => show(e.target.closest('[data-tip]')));
  el.addEventListener('focusout', () => (tip.hidden = true));
  body.addEventListener('scroll', () => (tip.hidden = true));
}

// 0 and three or four round steps above the largest value; least: the smallest step.
export function ticks(max, least = 0) {
  if (max <= 0) return [0];
  const raw = Math.max(max / 4, least);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw && (!least || Number.isInteger(s)));
  const out = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v);
  if (out.at(-1) < max) out.push(out.at(-1) + step);
  return out;
}
