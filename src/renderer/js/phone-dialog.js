// "Resim çek": the QR code that opens the form on the phone. Resolves with
// 'camera' when this computer's own camera is wanted, else when it is closed or
// the form has arrived.

import { api } from './api.js';
import { esc, modal, toast } from './ui.js';
import { qrSvg } from '../../shared/qr.js';

export async function phoneDialog({ id, form }) {
  const body = document.createElement('div');
  body.className = 'phone-link';
  let links = [];
  let at = 0;

  const draw = (on) => {
    body.innerHTML = !on
      ? '<button type="button" class="btn primary" data-l="start">Telefon bağlantısını aç</button>'
      : links.length
        ? `<div class="phone-qr">${qrSvg(links[at].url)}</div>
          <p>iPhone’un kamerasını karekoda tut. Telefon bu bilgisayarla aynı Wi-Fi’da olmalı.</p>
          ${links.length > 1 ? `<select class="input" aria-label="Ağ">${links.map((l, n) => `<option value="${n}"${n === at ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : ''}
          <button type="button" class="link-btn" data-l="stop">Telefon bağlantısını kapat</button>`
        : '<p>Bu bilgisayar bir ağa bağlı değil. Wi-Fi’a bağlanıp tekrar dene.</p>';
  };
  const show = (r) => {
    if (!r.ok) return toast(r.error, { error: true });
    links = r.links;
    at = 0;
    draw(r.on);
  };

  body.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-l]')?.dataset.l;
    if (act === 'start') show(await api.phone.start());
    if (act === 'stop') show(await api.phone.stop());
  });
  body.addEventListener('change', (e) => {
    at = Number(e.target.value);
    draw(true);
  });

  show(await api.phone.focus({ id, form: form.key }));
  let off = () => {};
  const r = await modal({
    title: form.label,
    body,
    buttons: [
      { label: 'Bu bilgisayarın kamerası', value: 'camera' },
      { label: 'Kapat', value: null },
    ],
    onOpen: (_box, finish) => {
      off = api.phone.onSaved((s) => s.id === id && s.form === form.key && finish(null));
    },
  });
  off?.();
  api.phone.focus(null);
  return r;
}
