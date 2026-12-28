// Ayarlar › Rapor şablonları: per kind of report, its Word template and the
// finished reports kept as examples.

import { api } from './api.js';
import { icon } from './icons.js';
import { esc, toast } from './ui.js';
import { REPORT_KINDS, TEMPLATE_PARTS } from '../../shared/projects.js';

export function mountTemplates(el) {
  if (!api.projects) {
    el.innerHTML = '<p class="hint">Şablonlar yalnız masaüstü uygulamasında yüklenir.</p>';
    return;
  }

  async function draw() {
    const r = await api.projects.templates();
    if (!r.ok) toast(r.error, { error: true });
    const texts = r.texts ?? [];
    const { forms = [] } = await api.projects.testForms();
    el.innerHTML = `<div class="prj-tpl tpl-texts"><header><h4>Hazır test metinleri</h4><span class="muted small">${texts.length || ''}</span><span class="flex"></span><button type="button" class="btn small" data-texts>${icon('upload', 14)}Yükle</button></header>
      <p class="hint">${texts.length ? esc(texts.map((t) => t.name).join(' · ')) : 'Prosedür ve sonuç metinlerinin dosyasını (.json) buraya yükle.'}</p></div>
      <div class="prj-tpl tpl-texts"><header><h4>Test öncesi formlar</h4><span class="muted small">${forms.length || ''}</span><span class="flex"></span><button type="button" class="btn small" data-forms>${icon('upload', 14)}Yükle</button></header>
      <p class="hint">${forms.length ? esc(forms.map((f) => f.label).join(' · ')) : 'Boş takip formunu, risk analizini ve kontrol listelerini (.xlsx) birlikte seçip yükle.'}</p></div>` + REPORT_KINDS.map((k) => {
      const kind = r.kinds?.[k.id];
      return `<div class="tpl-kind" data-kind="${k.id}"><b>${esc(k.label)}</b>${TEMPLATE_PARTS.map((x) => {
        const files = kind?.[x.key] ?? [];
        // Only Word's newer format can be filled in.
        const usable = x.key !== 'sablon' || !files.length || files.some((f) => /\.(docx|dotx)$/i.test(f.name));
        return `<div class="prj-tpl" data-part="${x.key}">
          <header><h4>${esc(x.label)}</h4><span class="flex"></span>
            <button type="button" class="icon-btn small" data-t="folder" title="Klasörde göster">${icon('external', 14)}</button>
            <button type="button" class="btn small" data-t="add">${icon('upload', 14)}Yükle</button></header>
          ${files.map((f) => `<button type="button" class="prj-file" data-file="${esc(f.name)}" title="${esc(f.name)} (aç)">${icon('notes', 15)}<span>${esc(f.name)}</span></button>`).join('') || `<p class="hint">${esc(x.hint)}</p>`}
          ${usable ? '' : '<p class="hint prj-bad">Eski .doc dosyası doldurulamıyor. Word’de .docx olarak kaydedip yeniden yükle.</p>'}
        </div>`;
      }).join('')}</div>`;
    }).join('');
  }

  el.onclick = async (e) => {
    const d = (name) => e.target.closest(`[data-${name}]`)?.dataset[name];
    if (d('texts') != null) {
      const r = await api.projects.pickTexts();
      if (!r.ok) return toast(r.error, { error: true });
      if (!r.added) return;
      toast(r.added.length ? `${r.added.length} test metni eklendi: ${r.added.join(', ')}.${r.kept ? ` Var olan ${r.kept} metin değişmedi.` : ''}` : 'Yeni test metni yok; var olanlar değişmedi.', { timeout: 8000 });
      return draw();
    }
    if (d('forms') != null) {
      const r = await api.projects.pickForms();
      if (!r.ok) return toast(r.error, { error: true });
      if (r.added.length) toast(`${r.added.length} form yüklendi.`);
      if (r.failed.length) toast(`Yüklenemedi: ${r.failed.map((f) => `${f.name} (${f.error})`).join(', ')}`, { error: true, timeout: 9000 });
      return draw();
    }
    const kind = d('kind');
    const part = d('part');
    if (!part) return;
    if (d('t') === 'add') {
      const r = await api.projects.pickTemplates(kind, part);
      if (!r.ok) return toast(r.error, { error: true });
      if (r.added.length) toast(`${r.added.length} dosya yüklendi.`);
      if (r.failed.length) toast(`Yüklenemedi: ${r.failed.map((f) => f.name).join(', ')}`, { error: true });
      return draw();
    }
    if (!d('t') && !d('file')) return;
    const r = await api.projects.openTemplate(kind, part, d('file'));
    if (!r.ok) toast(r.error, { error: true });
  };
  draw();
}
