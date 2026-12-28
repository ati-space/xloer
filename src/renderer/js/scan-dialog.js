// Paper forms photographed into one PDF: with a camera of this computer or from
// picture files. Every page is found, straightened and whitened (scan.js); its
// corners can be dragged when the page was not found right.

import { icon } from './icons.js';
import { esc, modal, toast } from './ui.js';
import { detectPage, pageSize, straighten, whiten } from '../../shared/scan.js';

const MAX_SIDE = 3000;
const CAMERA_KEY = 'xloer-camera';

export const isImageFile = (f) => /^image\//.test(f.type) || /\.(png|jpe?g|bmp|gif|webp|heic|tiff?)$/i.test(f.name);

function canvasOf(source, w, h) {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, c.width, c.height);
  return c;
}
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;

function makePage(canvas) {
  return { canvas, corners: detectPage(pixels(canvas), canvas.width, canvas.height).map((p) => [...p]) };
}

// The page as it goes into the PDF.
function scanned(page, longSide) {
  const { width, height } = pageSize(page.corners, page.canvas.width, page.canvas.height, longSide);
  const flat = straighten(pixels(page.canvas), page.canvas.width, page.canvas.height, page.corners, width, height);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  out.getContext('2d').putImageData(new ImageData(whiten(flat, width, height), width, height), 0, 0);
  return out;
}

function turned(page) {
  const { canvas } = page;
  const c = document.createElement('canvas');
  c.width = canvas.height;
  c.height = canvas.width;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(canvas, 0, 0);
  // Clockwise: what was the bottom left is the top left now.
  const at = page.corners.map(([x, y]) => [1 - y, x]);
  return { canvas: c, corners: [at[3], at[0], at[1], at[2]] };
}

// files: pictures to begin with; without any, the camera opens at once.
// phone: on the phone's page, where the phone's own camera app takes the picture.
// direct: there it opens at once; browsers allow that only right after a tap.
// Returns the pages as JPEG bytes, or null.
export async function scanDialog({ title, files = [], decode, phone = false, direct = false }) {
  const pages = [];
  let current = -1;
  let stream = null;
  let closed = false;
  const body = document.createElement('div');
  body.className = 'scan';
  body.innerHTML = `
    <div class="scan-stage"><video autoplay playsinline muted hidden></video><div class="scan-photo" hidden></div><p class="empty"></p></div>
    <div class="scan-bar">
      <button type="button" class="btn primary" data-s="shoot" hidden>Çek</button>
      <button type="button" class="btn${phone ? ' primary' : ''}" data-s="camera">${icon('plus', 15)}Sayfa çek</button>
      <button type="button" class="btn" data-s="files">${icon('upload', 15)}Resim ekle</button>
      <select class="input" aria-label="Kamera" hidden></select>
      <span class="flex"></span>
      <button type="button" class="btn small" data-s="turn">${icon('restore', 14)}Döndür</button>
      <button type="button" class="btn small" data-s="drop">${icon('trash', 14)}Sayfayı sil</button>
    </div>
    <div class="scan-strip"></div>
    <input type="file" accept="image/*,.heic,.tif,.tiff" multiple hidden>${phone ? '<input type="file" accept="image/*" capture="environment" data-capture hidden>' : ''}`;
  const $ = (s) => body.querySelector(s);
  const video = $('video');
  const photo = $('.scan-photo');
  const picker = $('input[type="file"]');
  const capture = $('[data-capture]');
  const cameras = $('select');

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  }

  async function openCamera(id = null) {
    stopCamera();
    let kept = id;
    try {
      kept ??= localStorage.getItem(CAMERA_KEY);
    } catch {}
    const size = { width: { ideal: 3840 }, height: { ideal: 2160 } };
    try {
      const made = await navigator.mediaDevices.getUserMedia({ video: { ...size, ...(kept && { deviceId: { ideal: kept } }) } });
      if (closed) return made.getTracks().forEach((t) => t.stop());
      stream = made;
    } catch {
      current = pages.length - 1;
      draw();
      $('.empty').textContent = 'Kamera açılamadı. Telefonla çektiğin resimleri “Resim ekle” ile seçebilirsin.';
      return;
    }
    video.srcObject = stream;
    current = -1;
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const on = stream?.getVideoTracks()[0]?.getSettings().deviceId;
    cameras.innerHTML = list.map((d, n) => `<option value="${esc(d.deviceId)}"${d.deviceId === on ? ' selected' : ''}>${esc(d.label || `Kamera ${n + 1}`)}</option>`).join('');
    draw();
  }

  function thumb(page) {
    const c = scanned(page, 260);
    page.thumb?.replaceWith(c);
    page.thumb = c;
    return c;
  }

  function draw() {
    const page = pages[current];
    const live = !!stream && !page;
    video.hidden = !live;
    $('[data-s="shoot"]').hidden = !live;
    $('[data-s="camera"]').hidden = live;
    cameras.hidden = !live || cameras.options.length < 2;
    $('[data-s="turn"]').hidden = $('[data-s="drop"]').hidden = !page;
    $('.empty').hidden = live || !!page;
    $('.empty').textContent = 'Sayfanın resmini çek ya da resim ekle.';
    photo.hidden = !page;
    if (page) {
      photo.replaceChildren(page.canvas);
      photo.style.aspectRatio = `${page.canvas.width} / ${page.canvas.height}`;
      photo.style.setProperty('--shape', page.canvas.width / page.canvas.height);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      line.setAttribute('viewBox', '0 0 100 100');
      line.setAttribute('preserveAspectRatio', 'none');
      line.innerHTML = '<polygon/>';
      photo.append(line);
      const outline = () => line.firstChild.setAttribute('points', page.corners.map(([x, y]) => `${x * 100},${y * 100}`).join(' '));
      outline();
      page.corners.forEach((c, i) => {
        const dot = document.createElement('i');
        const place = () => Object.assign(dot.style, { left: `${c[0] * 100}%`, top: `${c[1] * 100}%` });
        place();
        dot.title = 'Sayfanın köşesine sürükle';
        dot.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          dot.setPointerCapture(e.pointerId);
          const move = (ev) => {
            const r = photo.getBoundingClientRect();
            c[0] = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
            c[1] = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
            place();
            outline();
          };
          const up = () => {
            dot.removeEventListener('pointermove', move);
            thumb(page);
          };
          dot.addEventListener('pointermove', move);
          dot.addEventListener('lostpointercapture', up, { once: true });
        });
        photo.append(dot);
        page.corners[i] = c;
      });
    }
    const strip = $('.scan-strip');
    strip.replaceChildren(
      ...pages.map((p, n) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.page = n;
        b.title = `Sayfa ${n + 1}`;
        b.setAttribute('aria-pressed', String(n === current));
        b.append(p.thumb ?? thumb(p));
        return b;
      }),
    );
    const save = body.closest('.modal')?.querySelector('.modal-foot .primary');
    if (save) {
      save.disabled = !pages.length;
      save.textContent = pages.length ? `PDF’e kaydet (${pages.length} sayfa)` : 'PDF’e kaydet';
    }
  }

  async function addFiles(list) {
    for (const f of list.filter(isImageFile)) {
      try {
        const image = await createImageBitmap(f).catch((err) => {
          if (decode) return decode(f);
          throw err;
        });
        pages.push(makePage(canvasOf(image, image.width, image.height)));
      } catch {
        toast(`Resim açılamadı: ${f.name}`, { error: true });
      }
    }
    if (closed) return;
    stopCamera();
    current = pages.length - 1;
    draw();
  }

  for (const input of [picker, capture]) {
    input?.addEventListener('change', async () => {
      const list = [...input.files];
      input.value = '';
      await addFiles(list);
    });
  }
  cameras.addEventListener('change', () => {
    try {
      localStorage.setItem(CAMERA_KEY, cameras.value);
    } catch {}
    openCamera(cameras.value);
  });
  body.addEventListener('click', (e) => {
    const n = e.target.closest('[data-page]')?.dataset.page;
    if (n != null) {
      stopCamera();
      current = Number(n);
      return draw();
    }
    switch (e.target.closest('[data-s]')?.dataset.s) {
      case 'shoot':
        // Stays on the camera: the next page follows.
        if (!video.videoWidth) return;
        pages.push(makePage(canvasOf(video, video.videoWidth, video.videoHeight)));
        return draw();
      case 'camera':
        return phone ? capture.click() : openCamera();
      case 'files':
        return picker.click();
      case 'turn':
        pages[current] = turned(pages[current]);
        return draw();
      case 'drop':
        pages.splice(current, 1);
        current = Math.min(current, pages.length - 1);
        return draw();
    }
  });

  const ok = await modal({
    title,
    body,
    className: 'scan-modal',
    sticky: true,
    buttons: [
      { label: 'Vazgeç', value: null },
      { label: 'PDF’e kaydet', primary: true, value: () => true },
    ],
    onOpen: () => {
      draw();
      if (files.length) addFiles(files);
      else if (!phone) openCamera();
      else if (direct) capture.click();
    },
  });
  closed = true;
  stopCamera();
  if (!ok || !pages.length) return null;
  const out = [];
  for (const p of pages) {
    const blob = await new Promise((r) => scanned(p, 2200).toBlob(r, 'image/jpeg', 0.82));
    out.push(new Uint8Array(await blob.arrayBuffer()));
  }
  return out;
}
