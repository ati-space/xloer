// "Resim çek": asks the phone for a form. The QR code is shown only until a
// phone has read it, or when asked for; after that the page on the phone opens
// the form by itself. Resolves with 'camera' when this computer's own camera is
// wanted, else null.

import { api } from './api.js';
import { esc, modal, toast } from './ui.js';
import { qrSvg } from '../../shared/qr.js';

// form: what to photograph (with the project's id), or null to set the phone up.
// onCamera: this computer's camera, chosen after the phone was asked.
export async function phoneDialog({ id, form = null, onCamera }) {
  const first = form ? await api.phone.focus({ id, form: form.key }) : await api.phone.state();
  if (!first.ok) return void toast(first.error, { error: true });
  const asked = () => toast(`Telefonda “${form.label}” açılıyor.`, { timeout: 6000, action: { label: 'Bu bilgisayarın kamerası', run: onCamera } });
  if (form && first.seen === 'now') return void asked();

  const body = document.createElement('div');
  body.className = 'phone-link';
  let state = first;
  let at = 0;
  let code = !form || first.seen === 'never';

  const draw = () => {
    const { on, links, seen } = state;
    body.innerHTML = !on
      ? '<p>Telefonu bir kez bağla; sonra belge başlıkları telefonda durur, her seferinde karekod okutmazsın.</p><button type="button" class="btn primary" data-l="start">Telefon bağlantısını aç</button>'
      : !code
        ? '<p>Telefondaki Xloer sayfasını aç; belge kendiliğinden gelir.</p><button type="button" class="link-btn" data-l="code">Karekodu göster</button>'
        : links.length
          ? `<div class="phone-qr">${qrSvg(links[at].url)}</div>
          <p>iPhone’un kamerasını karekoda tut. Telefon bu bilgisayarla aynı Wi-Fi’da olmalı. Bir kez okutmak yeter: sayfayı telefonda açık tut ya da Paylaş › Ana Ekrana Ekle ile sakla.</p>
          ${links.length > 1 ? `<select class="input" aria-label="Ağ">${links.map((l, n) => `<option value="${n}"${n === at ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : ''}
          ${seen === 'now' ? '<p><b>Telefon bağlı.</b></p>' : ''}
          <button type="button" class="link-btn" data-l="stop">Telefon bağlantısını kapat</button>`
          : '<p>Bu bilgisayar bir ağa bağlı değil. Wi-Fi’a bağlanıp tekrar dene.</p>';
  };
  const take = (r) => {
    if (!r.ok) return toast(r.error, { error: true });
    if (r.links.length !== state.links.length) at = 0;
    const same = JSON.stringify([r.on, r.seen, r.links]) === JSON.stringify([state.on, state.seen, state.links]);
    state = r;
    if (!same) draw();
  };

  body.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-l]')?.dataset.l;
    if (act === 'code') {
      code = true;
      draw();
    }
    if (act === 'start' || act === 'stop') {
      code = true;
      take(await api.phone[act]());
    }
  });
  body.addEventListener('change', (e) => {
    at = Number(e.target.value);
    draw();
  });

  draw();
  let timer = 0;
  const r = await modal({
    title: form?.label ?? 'Telefon',
    body,
    buttons: [...(form ? [{ label: 'Bu bilgisayarın kamerası', value: 'camera' }] : []), { label: 'Kapat', value: null }],
    onOpen: (_box, finish) => {
      timer = setInterval(async () => {
        const now = await api.phone.state();
        if (!now.ok) return;
        take(now);
        if (form && now.seen === 'now') finish('phone');
      }, 1000);
    },
  });
  clearInterval(timer);
  if (r === 'phone') return void asked();
  if (form) api.phone.focus(null);
  return r;
}
