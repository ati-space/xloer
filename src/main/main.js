// Xloer main process: owns the data, the main window, the desktop widget and
// the tray icon. Windows never touch the file; they send actions over IPC and
// get the whole state back after every change, so the main window and the
// widget always show the same thing.

import { app, BrowserWindow, ClipboardItem, Menu, Notification, Tray, clipboard, dialog, ipcMain, nativeImage, nativeTheme, screen, shell } from 'electron';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dispatch, normalizeState, todayStr } from '../shared/store.js';
import { seedState } from '../shared/seed.js';
import { parseTasksCsv } from '../shared/tasks-csv.js';
import { createStorage } from './storage.js';
import { createFastShot } from './fastshot.js';
import { addFiles, addForms, addTemplates, addTexts, createPartFolder, createProjectFolder, createTestFolders, listForms, makeTemplateDir, movePartFolder, newestTemplate, partMisplaced, readTexts, renameProjectFolder, scanProject, scanTemplates, sectionDir, sectionFile, templateFile, writeForm, writeNew } from './projects.js';
import { buildReport, reportFileName } from './report.js';
import { loadPicture, photoDay } from './pictures.js';
import { findProjects } from './archive.js';
import { writeZip } from './zip.js';
import { clearSent, placeThere, planSend, sendFolder } from './transfer.js';
import { addTestForms, deviceForm, fillTestForm, formsToPdf, listTestForms, readParams, readRiskForm, seedTestForms, writeParams } from './test-forms.js';
import { mergePdfs } from './pdf-merge.js';
import { onceName, paramsText } from '../shared/test-forms.js';
import { RISK, riskJob, riskKnown } from '../shared/risk-form.js';
import { askMfiles } from './mfiles.js';
import { MF_CLASS, MF_FIELDS, MF_REPORT, MF_TITLE, MF_TYPE, factsFrom, valueOf } from '../shared/mfiles.js';
import { wordToPdf } from './word.js';
import { createPhone } from './phone.js';
import { makePdf } from '../shared/pdf.js';
import { forReport, knownCustomers, projectCustomer, reportInfo, titleFacts } from '../shared/project-facts.js';
import { readWorkbook } from '../shared/xlsx.js';
import { parseInstrumentWorkbook } from '../shared/instruments.js';
import { invoiceWorkbookParts } from '../shared/invoice-export.js';
import { PROJECT_SECTIONS, DEVICE_FILE, FORMS, FORMS_FOLDER, INSTRUMENTS_FILE, JOINED_FILE, PRINT_FILE, REPORT_KINDS, TEMPLATES_FOLDER, TEST_GROUPS, doneFormOf, folderSafe, groupOf, partsOf, projectYear, sectionOf } from '../shared/projects.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const RENDERER = path.join(here, '..', 'renderer');
const PRELOAD = path.join(here, 'preload.cjs');
const ICON = path.join(here, '..', '..', 'build', 'icon.png');
const isWin = process.platform === 'win32';
const autostarted = process.argv.includes('--autostart');
// See self-test.js.
const selfTest = process.env.XLOER_SELF_TEST;
// The copy for trying things out (scripts/make-trial.js): beside the installed
// Xloer, on data of its own, without its updates, start-up entry or reminders.
const trial = app.getName() === 'Xloer Deneme';

const startedAt = Date.now();
let state;
let storage;
let rev = 0;
let mainWin = null;
let widgetWin = null;
let tray = null;
let updater = null;
let fastshot = null;
let phone = null;
// The form the computer wants photographed right now: { id, form, at }.
let phoneFocus = null;
// The project open on this computer, shown on the phone by itself.
let phoneCurrent = null;
let quitting = false;
// What the main window should show once it has loaded: {type:'task', id} or {type:'update'}.
let pendingNav = null;

if (process.env.XLOER_DATA_DIR) app.setPath('userData', process.env.XLOER_DATA_DIR);
else if (selfTest) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'xloer-self-test-')));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Closing the window leaves Xloer in the tray. Opened again after its own
    // files changed (run from its folder only), it starts anew with them.
    if (!app.isPackaged && !selfTest && changedSince(startedAt)) {
      app.relaunch();
      return app.quit();
    }
    showMain();
  });
  app.whenReady().then(start);
}

function changedSince(at) {
  const src = path.join(here, '..');
  return fs.readdirSync(src, { recursive: true }).some((f) => fs.statSync(path.join(src, f)).mtimeMs > at);
}

// The main window comes first and shows at once (in its theme's colour);
// the widget, the tray icon and the updater follow once it has painted, so
// they do not hold up the start.
function start() {
  if (isWin) app.setAppUserModelId(trial ? 'com.mericsdc.xloer.deneme' : 'com.mericsdc.xloer');
  setupMenu();
  storage = createStorage(app.getPath('userData'));
  // It starts on a copy of the real data; the real file is only read.
  if (trial && !selfTest) storage.startFrom(path.join(app.getPath('appData'), 'Xloer', 'xloer-data.json'));
  storage.keepBeforeUpdate(app.getVersion());
  state = storage.load();
  if (!state) {
    state = seedState();
    storage.saveNow(state);
  }
  if (!state.settings.devicesNamesFixed) repairDeviceNames();
  registerIpc();
  loadInstrumentList();
  nativeTheme.themeSource = state.settings.theme;
  nativeTheme.on('updated', updateThemeColors);
  if (autostarted) return startRest();
  createMainWindow();
  let started = false;
  const rest = () => {
    if (started) return;
    started = true;
    startRest();
  };
  mainWin.once('ready-to-show', () => setTimeout(rest, 150));
  setTimeout(rest, 2500);
  if (selfTest) {
    import('./self-test.js').then(({ runSelfTest }) =>
      runSelfTest(selfTest, { main: () => mainWin, widget: () => widgetWin, updater: () => updater, state: () => state, apply, storage, loginItemPath }),
    );
  }
}

async function startRest() {
  createTray();
  // Not in the self-test: the checked installers run without anyone dragging files.
  // Beside the installed Xloer there would be two of them.
  if (!selfTest && !trial) fastshot = createFastShot({ onState: () => updateTrayMenu() });
  applySettings(null);
  if (!selfTest) phone.resume().catch(() => {});
  if (trial) return updateTrayMenu();
  // electron-updater and its dependencies load only now.
  const { createUpdater } = await import('./updater.js');
  updater = createUpdater({
    broadcast: (update) => {
      sendAll('update:state', update);
      updateTrayMenu();
    },
    beforeInstall: () => {
      quitting = true;
      storage.flush();
    },
    // An older version may not know newer fields; a copy keeps them.
    beforeRollback: (version) => storage.snapshot(state, `surum-donusu-oncesi-v${version}`),
  });
  updater.setAutomatic(state.settings.autoUpdate);
  updateTrayMenu();
  sendAll('update:state', updater.get());
  checkReminders();
  setInterval(checkReminders, REMIND_EVERY);
}

// ---------------------------------------------------------------- notices

// Things to tell the main window once it is up (app:notices).
const notices = [];

// 1.18.0 merged test systems by dropping their capacity and model
// ("70kN Sarsıcı" → "Sarsıcı", "ASLI TH-1728" → "ASLI"). Once: every row
// gets its name back from the newest backup made before that version, the
// names of one system go under its main name (store.js device/repair-names),
// and the window lists both, with a way back.
function repairDeviceNames() {
  let before = null;
  if (state.settings.devicesMergedByName) {
    for (const file of storage.backupFiles()) {
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (raw?.settings?.devicesMergedByName) continue;
        before = { rows: {}, devices: Array.isArray(raw.devices) ? raw.devices : [] };
        for (const inv of raw.invoices ?? []) for (const r of inv.rows ?? []) before.rows[`${inv.id}:${r.id}`] = r.device;
        break;
      } catch {
        // An unreadable backup: try the next one.
      }
    }
  }
  const undo = structuredClone({ invoices: state.invoices, devices: state.devices, testTypes: state.testTypes, deviceAliases: state.deviceAliases });
  const result = apply({ type: 'device/repair-names', before });
  if (result.restored.length || result.merged.length) notices.push({ type: 'device-names', ...result, undo });
}

// ---------------------------------------------------------------- reminders

// A task with a date and a time reminds once when that moment comes: a
// Windows notification, or a tray balloon in the portable build (it has no
// Start menu entry, which notifications need). Clicking it opens the task.
// A moment that passed while Xloer was closed reminds at the next start,
// up to a week late.
const REMIND_EVERY = 20 * 1000;
const REMIND_LATE = 7 * 24 * 60 * 60 * 1000;
let balloonTask = null;
// Held until closed, so a notification is not collected before its click.
const notifications = new Set();

function checkReminders() {
  const now = Date.now();
  for (const t of state.tasks) {
    if (t.done || t.deletedAt || !t.due || !t.dueTime) continue;
    const at = `${t.due} ${t.dueTime}`;
    const time = new Date(`${t.due}T${t.dueTime}:00`).getTime();
    if (t.remindedFor === at || time > now || now - time > REMIND_LATE) continue;
    apply({ type: 'task/reminded', id: t.id, at });
    remind(t);
  }
}

function remind(t) {
  const title = `Xloer · ${t.dueTime}`;
  const body = t.title || 'Başlıksız görev';
  if (process.env.PORTABLE_EXECUTABLE_FILE || !Notification.isSupported()) {
    if (!tray) return;
    balloonTask = t.id;
    tray.displayBalloon({ iconType: 'info', title, content: body });
    return;
  }
  const n = new Notification({ title, body, icon: ICON });
  notifications.add(n);
  n.on('click', () => navigate({ type: 'task', id: t.id }));
  n.on('close', () => notifications.delete(n));
  n.show();
}

app.on('before-quit', () => {
  quitting = true;
  storage?.flush();
  fastshot?.stop();
});
// The tray keeps the app alive; quitting goes through the tray menu.
app.on('window-all-closed', () => {});
app.on('activate', () => showMain());

// ---------------------------------------------------------------- state

function apply(action) {
  const before = JSON.stringify(state.settings);
  const result = dispatch(state, action);
  rev++;
  storage.scheduleSave(state);
  sendAll('state:changed', { state, rev });
  if (JSON.stringify(state.settings) !== before) applySettings(JSON.parse(before));
  return result;
}

const templatesRoot = () => state.settings.templatesDir || (state.settings.projectsDir && path.join(state.settings.projectsDir, TEMPLATES_FOLDER));

// The device list kept with the report templates fills an empty Cihazlar.
async function loadInstrumentList() {
  if (state.instruments.length || !templatesRoot()) return;
  let bytes;
  try {
    bytes = await fs.promises.readFile(path.join(templatesRoot(), INSTRUMENTS_FILE));
  } catch {
    return; // no list there
  }
  try {
    const items = parseInstrumentWorkbook(await readWorkbook(new Uint8Array(bytes), async (d) => zlib.inflateRawSync(d)));
    if (items.length && !state.instruments.length) apply({ type: 'instrument/import', items });
  } catch (err) {
    console.error('Cihaz listesi okunamadı:', err);
  }
}

function sendAll(channel, payload) {
  for (const w of [mainWin, widgetWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

// Shows the main window and has it open a task or the update dialog.
function navigate(target) {
  if (mainWin && !mainWin.webContents.isLoading()) mainWin.webContents.send('nav', target);
  else pendingNav = target;
  showMain();
}

function setWidget(patch) {
  apply({ type: 'settings/update', patch: { widget: patch } });
}

function applySettings(prev) {
  const s = state.settings;
  nativeTheme.themeSource = s.theme;
  if (s.widget.visible && !widgetWin) createWidget();
  if (!s.widget.visible && widgetWin) widgetWin.close();
  if (widgetWin) {
    widgetWin.setAlwaysOnTop(s.widget.alwaysOnTop, 'floating');
    widgetWin.setOpacity(s.widget.opacity);
    widgetWin.setMovable(!s.widget.locked);
    widgetWin.setResizable(!s.widget.locked);
  }
  if (!prev || prev.startWithWindows !== s.startWithWindows) updateLoginItem();
  if (!prev || prev.autoUpdate !== s.autoUpdate) updater?.setAutomatic(s.autoUpdate);
  if (!prev || prev.fastshot !== s.fastshot) fastshot?.set(s.fastshot);
  updateThemeColors();
  updateTrayMenu();
}

// The portable build runs from its unpacked copy; Windows starts the .exe itself.
const loginItemPath = () => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;

function updateLoginItem() {
  if (!isWin || !app.isPackaged || selfTest || trial) return;
  app.setLoginItemSettings({ openAtLogin: state.settings.startWithWindows, path: loginItemPath(), args: ['--autostart'] });
}

// The window colours of the chosen theme, light or dark (see shared/themes.js).
function colors() {
  // As --bg-list and --text in css/cam.css. The window buttons lie on the page.
  const c = nativeTheme.shouldUseDarkColors ? { bg: '#060b18', text: '#f1f5fd' } : { bg: '#e4eaf4', text: '#0e1a31' };
  return { bg: c.bg, widget: c.bg, overlay: { color: '#00000000', symbolColor: c.text, height: 32 } };
}

function updateThemeColors() {
  const c = colors();
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.setBackgroundColor(c.bg);
    if (isWin) mainWin.setTitleBarOverlay(c.overlay);
  }
  if (widgetWin && !widgetWin.isDestroyed()) widgetWin.setBackgroundColor(c.widget);
}

// ---------------------------------------------------------------- windows

// v8CacheOptions: compiled page scripts are cached from the first run, so
// later starts skip compiling them again.
function webPreferences() {
  return { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, v8CacheOptions: 'bypassHeatCheck' };
}

function onScreen(b) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  return screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y >= a.y - 10 && b.y < a.y + a.height - 40);
}

function harden(win) {
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
    });
  }
}

function createMainWindow() {
  const saved = storage.windowState().main ?? {};
  const c = colors();
  mainWin = new BrowserWindow({
    width: saved.width ?? 1180,
    height: saved.height ?? 760,
    ...(onScreen(saved) ? { x: saved.x, y: saved.y } : {}),
    minWidth: 720,
    minHeight: 460,
    // Shown at once in its theme's colour; a maximised one after maximising.
    show: !saved.maximized,
    title: 'Xloer',
    icon: ICON,
    backgroundColor: c.bg,
    titleBarStyle: 'hidden',
    ...(isWin ? { titleBarOverlay: c.overlay } : { trafficLightPosition: { x: 16, y: 10 } }),
    webPreferences: webPreferences(),
  });
  if (saved.maximized) {
    mainWin.maximize();
    mainWin.show();
  }
  harden(mainWin);
  mainWin.loadFile(path.join(RENDERER, 'index.html'));
  for (const name of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    mainWin.on(name, () => mainWin.webContents.send('win:state', winState()));
  }
  mainWin.on('close', (e) => {
    stopResize();
    storage.saveWindowState('main', { ...baseBounds(), maximized: mainWin.isMaximized() });
    if (quitting) return;
    if (state.settings.closeToTray) {
      e.preventDefault();
      mainWin.hide();
      trayHint();
    } else {
      quitting = true;
      app.quit();
    }
  });
  mainWin.on('closed', () => {
    mainWin = null;
    grown = { width: 0, shift: 0, x: null };
  });
}

// ---------------------------------------------------------------- detail panel room

// The task panel opens outward (see main-view.js): the window grows to the
// right by the panel's width, moving left only as far as the screen edge
// needs, and gives that room back when the panel closes. A maximised or
// full-screen window keeps its size. grown is the room taken so far; the
// saved window size leaves it out.
let grown = { width: 0, shift: 0, x: null };
let resizing = null;

const winState = () => ({ maximized: mainWin.isMaximized(), fullScreen: mainWin.isFullScreen() });
const canResize = () => mainWin && !mainWin.isMaximized() && !mainWin.isFullScreen();

function baseBounds() {
  const b = mainWin.getNormalBounds();
  const [minWidth] = mainWin.getMinimumSize();
  return { ...b, x: b.x === grown.x ? b.x + grown.shift : b.x, width: Math.max(minWidth, b.width - grown.width) };
}

function stopResize() {
  if (!resizing) return;
  clearInterval(resizing.timer);
  if (mainWin && !mainWin.isDestroyed()) mainWin.setBounds(resizing.to);
  resizing = null;
}

// Moves the window's edges to `to` over 200 ms, easing out.
function resizeTo(to) {
  stopResize();
  const from = mainWin.getBounds();
  const start = Date.now();
  const timer = setInterval(() => {
    if (!mainWin || mainWin.isDestroyed()) return clearInterval(timer);
    const k = Math.min(1, (Date.now() - start) / 200);
    const e = 1 - (1 - k) ** 3;
    const at = (a, b) => Math.round(a + (b - a) * e);
    mainWin.setBounds({ x: at(from.x, to.x), y: to.y, width: at(from.width, to.width), height: to.height });
    if (k === 1) {
      clearInterval(timer);
      resizing = null;
    }
  }, 16);
  resizing = { timer, to };
}

// Returns how much wider the window gets (0 when it cannot grow).
function growWindow(by) {
  if (!canResize() || !(by > 0)) return 0;
  stopResize();
  const b = mainWin.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  const width = Math.min(b.width + by, Math.max(b.width, area.width));
  const x = Math.max(area.x, Math.min(b.x, area.x + area.width - width));
  const added = width - b.width;
  if (added <= 0) return 0;
  grown = { width: grown.width + added, shift: grown.shift + b.x - x, x };
  resizeTo({ ...b, x, width });
  return added;
}

// Returns how much narrower the window gets; never below what it had
// before the panel took room, nor below its minimum width.
function shrinkWindow(by) {
  if (!canResize() || !(by > 0)) return 0;
  stopResize();
  const b = mainWin.getBounds();
  const [minWidth] = mainWin.getMinimumSize();
  const width = Math.max(minWidth, b.width - Math.min(by, grown.width));
  const removed = b.width - width;
  // Moved left to make room: back to where it was, unless moved since.
  const back = b.x === grown.x ? grown.shift : 0;
  grown = { width: grown.width - removed, shift: 0, x: null };
  if (removed > 0 || back) resizeTo({ ...b, x: b.x + back, width });
  return removed;
}

function showMain() {
  if (!mainWin) return createMainWindow();
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

function createWidget() {
  const saved = storage.windowState().widget;
  const area = screen.getPrimaryDisplay().workArea;
  const bounds = onScreen(saved) ? saved : { width: 340, height: 560, x: area.x + area.width - 360, y: area.y + 24 };
  const w = state.settings.widget;
  widgetWin = new BrowserWindow({
    ...bounds,
    minWidth: 260,
    minHeight: 280,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: !w.locked,
    movable: !w.locked,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: w.alwaysOnTop,
    title: 'Xloer Widget',
    icon: ICON,
    backgroundColor: colors().widget,
    webPreferences: webPreferences(),
  });
  widgetWin.setOpacity(w.opacity);
  harden(widgetWin);
  widgetWin.loadFile(path.join(RENDERER, 'widget.html'));
  widgetWin.once('ready-to-show', () => widgetWin?.showInactive());
  let timer = null;
  const remember = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (widgetWin && !widgetWin.isDestroyed()) storage.saveWindowState('widget', widgetWin.getBounds());
    }, 400);
  };
  widgetWin.on('moved', remember);
  widgetWin.on('resized', remember);
  widgetWin.on('close', () => storage.saveWindowState('widget', widgetWin.getBounds()));
  widgetWin.on('closed', () => {
    widgetWin = null;
    // Closed some other way (Alt+F4): remember it as hidden.
    if (!quitting && state.settings.widget.visible) setWidget({ visible: false });
  });
}

// ---------------------------------------------------------------- tray & menu

function trayImage() {
  const base = nativeImage.createFromPath(ICON);
  if (base.isEmpty()) return base;
  const img = base.resize({ width: 16, height: 16, quality: 'best' });
  img.addRepresentation({ scaleFactor: 2, dataURL: base.resize({ width: 32, height: 32, quality: 'best' }).toDataURL() });
  return img;
}

function createTray() {
  tray = new Tray(trayImage());
  tray.setToolTip(app.getName());
  tray.on('click', () => showMain());
  tray.on('balloon-click', () => (balloonTask ? navigate({ type: 'task', id: balloonTask }) : showMain()));
}

function updateTrayMenu() {
  if (!tray) return;
  const w = state.settings.widget;
  const u = updater?.get() ?? { status: 'idle' };
  const updateItem =
    u.status === 'downloaded'
      ? { label: `Yeniden başlat ve güncelle (v${u.version})`, click: () => updater.install() }
      : u.status === 'available'
        ? { label: `Güncelleme var: v${u.version}`, click: () => navigate({ type: 'update' }) }
        : { label: 'Güncellemeleri denetle', enabled: u.status !== 'unsupported', click: () => navigate({ type: 'update' }) };
  tray.setToolTip(u.status === 'available' || u.status === 'downloaded' ? `Xloer — güncelleme var (v${u.version})` : app.getName());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Xloer’i aç', click: () => showMain() },
      updateItem,
      { type: 'separator' },
      { label: 'Widget’ı göster', type: 'checkbox', checked: w.visible, click: (item) => setWidget({ visible: item.checked }) },
      { label: 'Widget her zaman üstte', type: 'checkbox', checked: w.alwaysOnTop, click: (item) => setWidget({ alwaysOnTop: item.checked }) },
      { label: 'Widget konumunu kilitle', type: 'checkbox', checked: w.locked, click: (item) => setWidget({ locked: item.checked }) },
      ...fastshotMenu(),
      { type: 'separator' },
      {
        label: 'Çıkış',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

// FastShot's commands (src/main/fastshot.js), as in its own tray menu.
function fastshotMenu() {
  if (!fastshot?.running) return [];
  const { screenshot, record, recording } = fastshot.state;
  const run = (name) => () => fastshot.command(name);
  const withKeys = (label, keys) => (keys ? `${label}  (${keys})` : label);
  return [
    { type: 'separator' },
    { label: withKeys('Ekran görüntüsü al', screenshot), click: run('screenshot') },
    { label: recording ? 'Kaydı bitir' : withKeys('Alanı videoya kaydet', record), click: run('record') },
    {
      label: 'FastShot',
      submenu: [
        { label: 'Kaydırmalı ekran görüntüsü…', click: run('scrolling-capture') },
        { label: 'Yakalama kuyruğu…', click: run('capture-queue') },
        { type: 'separator' },
        { label: 'Son yakalamayı düzenle', click: run('edit-last') },
        { label: 'Geçmiş…', click: run('history') },
        { label: 'Görüntü veya video aç…', click: run('open') },
        { label: 'FastShot projesi aç…', click: run('open-project') },
        { label: 'Dosya çarkı…', click: run('wheel') },
        { label: 'Çeviri…', click: run('translate') },
        { type: 'separator' },
        { label: 'FastShot ayarları…', click: run('settings') },
      ],
    },
  ];
}

function trayHint() {
  if (state.settings.trayHintShown || !isWin || !tray) return;
  balloonTask = null;
  tray.displayBalloon({
    iconType: 'info',
    title: 'Xloer arka planda çalışıyor',
    content: 'Açmak için sistem tepsisindeki Xloer simgesine tıkla. Tamamen kapatmak için sağ tık → Çıkış.',
  });
  apply({ type: 'settings/update', patch: { trayHintShown: true } });
}

// Windows gets no menu bar. macOS (development) needs the Edit menu for
// copy/paste shortcuts in text fields.
function setupMenu() {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
}

// ---------------------------------------------------------------- ipc

function registerIpc() {
  ipcMain.handle('state:get', () => ({ state, rev }));

  ipcMain.handle('dispatch', (_e, action) => {
    try {
      return { ok: true, result: apply(action) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('nav:take', () => {
    const target = pendingNav;
    pendingNav = null;
    return target;
  });

  ipcMain.handle('app:open-task', (_e, id) => navigate({ type: 'task', id }));

  ipcMain.handle('app:show-main', () => {
    showMain();
  });

  // The updater loads a moment after start; until then it is "idle".
  ipcMain.handle('update:get', () => updater?.get() ?? { status: trial ? 'unsupported' : 'idle' });
  ipcMain.handle('update:check', () => updater?.check());
  ipcMain.handle('update:versions', async () => {
    try {
      return { ok: true, versions: (await updater?.versions()) ?? [] };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('update:install-version', (_e, version) => updater?.installVersion(version));
  ipcMain.handle('update:download', () => updater?.download());
  ipcMain.handle('update:install', () => updater?.install());
  ipcMain.handle('update:open-page', () => updater?.openPage());
  ipcMain.handle('update:open-panel', () => navigate({ type: 'update' }));

  const fromMain = (e) => mainWin && e.sender === mainWin.webContents;
  ipcMain.handle('win:state', (e) => (fromMain(e) ? winState() : null));
  ipcMain.handle('win:grow', (e, by) => (fromMain(e) ? growWindow(Number(by)) : 0));
  ipcMain.handle('win:shrink', (e, by) => (fromMain(e) ? shrinkWindow(Number(by)) : 0));

  ipcMain.handle('app:notices', () => notices.splice(0));

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    dataFile: storage.file,
    trial,
  }));

  ipcMain.handle('data:open-dir', () => shell.openPath(app.getPath('userData')));

  registerProjectIpc();

  // Rich copy: Outlook and Word take the HTML table, other apps the text.
  ipcMain.handle('clipboard:write', async (_e, { text, html }) => {
    await clipboard.write([new ClipboardItem({ 'text/plain': String(text ?? ''), 'text/html': String(html ?? '') })]);
  });

  ipcMain.handle('data:import-csv', async (e) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'İçe aktarılacak CSV dosyasını seç',
      filters: [{ name: 'Görev listesi (CSV)', extensions: ['csv'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return { ok: false, canceled: true };
    try {
      const parsed = parseTasksCsv(fs.readFileSync(filePaths[0], 'utf8'));
      storage.snapshot(state, 'ice-aktarma-oncesi');
      return { ok: true, result: { ...apply({ type: 'import/merge', lists: parsed.lists }), rows: parsed.count } };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // The invoices shown on the screen, in its order, as an Excel file.
  let exported = null;
  ipcMain.handle('invoice:export', async (e, { ids, name }) => {
    const invoices = ids.map((id) => state.invoices.find((i) => i.id === id)).filter(Boolean);
    const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Faturaları Excel’e aktar',
      defaultPath: path.join(app.getPath('documents'), `${folderSafe(name)}.xlsx`),
      filters: [{ name: 'Excel dosyası', extensions: ['xlsx'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    try {
      await fs.promises.writeFile(filePath, writeZip(invoiceWorkbookParts(invoices)));
      exported = filePath;
      return { ok: true, name: path.basename(filePath), count: invoices.length };
    } catch (err) {
      return { ok: false, error: err.code === 'EBUSY' || err.code === 'EPERM' ? 'Dosya yazılamadı. Excel’de açıksa kapatıp tekrar deneyin.' : `Dosya yazılamadı: ${err.message}` };
    }
  });
  ipcMain.handle('invoice:open-export', () => exported && shell.openPath(exported));

  ipcMain.handle('data:export-json', async (e) => {
    const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Xloer yedeğini kaydet',
      defaultPath: path.join(app.getPath('documents'), `Xloer-yedek-${todayStr()}.json`),
      filters: [{ name: 'Xloer yedeği', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    fs.writeFileSync(filePath, JSON.stringify(state, null, 2));
    return { ok: true, path: filePath };
  });

  ipcMain.handle('data:import-json', async (e) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Xloer yedeğini geri yükle',
      filters: [{ name: 'Xloer yedeği', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return { ok: false, canceled: true };
    try {
      const next = normalizeState(JSON.parse(fs.readFileSync(filePaths[0], 'utf8')));
      storage.snapshot(state, 'geri-yukleme-oncesi');
      apply({ type: 'state/replace', state: next });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: `Yedek okunamadı: ${err.message}` };
    }
  });
}

// shell.openPath reports a failure as text.
async function openPath(target) {
  const error = await shell.openPath(target);
  if (error) throw new Error(`Açılamadı: ${error}`);
}

// Projects: the folders on disk (projects.js) behind the Projeler screen.
function registerProjectIpc() {
  // Replies { ok, … } or { ok: false, error }, as 'dispatch' does.
  const handle = (channel, fn) =>
    ipcMain.handle(channel, async (e, arg) => {
      try {
        return { ok: true, ...(await fn(arg, BrowserWindow.fromWebContents(e.sender))) };
      } catch (err) {
        return { ok: false, error: err.message, code: err.code };
      }
    });
  const anyProject = (id) => {
    const p = state.projects.find((x) => x.id === id);
    if (!p) throw new Error('Proje bulunamadı');
    return p;
  };
  // One from the follow-up list has no folder until it is shown.
  const mustProject = (id) => {
    const p = anyProject(id);
    if (!p.folder) throw new Error('Bu projenin klasörü henüz gösterilmedi. Projeyi açıp “Klasörü göster”e bas.');
    return p;
  };

  ipcMain.handle('project:pick-dir', async (e, current) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Klasör seç',
      defaultPath: current || app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory'],
    });
    return canceled ? null : (filePaths[0] ?? null);
  });

  // The projects already in a folder of the computer: looked for here, taken
  // over with project:import. Only what was found can be taken over.
  let found = [];
  handle('project:find', async (current, win) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Projelerin bulunduğu klasörü seçin (ör. PROJELER)',
      defaultPath: current || (state.settings.projectsDir && path.dirname(state.settings.projectsDir)) || app.getPath('documents'),
      properties: ['openDirectory'],
    });
    if (canceled || !filePaths[0]) return { root: null };
    found = await findProjects(filePaths[0]);
    return { root: filePaths[0], found };
  });
  handle('project:import', (folders) => {
    const wanted = new Set(folders);
    const projects = found.filter((p) => wanted.has(p.folder));
    storage.snapshot(state, 'proje-alma-oncesi');
    return apply({ type: 'project/import', projects });
  });
  handle('project:open-report', async ({ id, file }) => {
    const p = mustProject(id);
    if (![...p.reports, ...p.offers].includes(file)) throw new Error('Dosya bulunamadı');
    await openPath(path.join(p.folder, file));
  });

  handle('project:create', async ({ name, root, customer }) => {
    const { folder } = await createProjectFolder(root, name);
    return { id: apply({ type: 'project/create', name, customer, folder }), folder };
  });

  // A project and its folder are named alike; a sub-project is named freely.
  handle('project:rename', async ({ id, name }) => {
    const p = anyProject(id);
    if (p.parent) throw new Error('Alt projenin klasörü yeniden adlandırılmaz');
    const folder = p.folder && (await renameProjectFolder(p.folder, name));
    apply({ type: 'project/rename', id, name: name.trim(), folder });
    return { folder };
  });

  handle('project:add-part', async ({ id, name }) => {
    const p = mustProject(id);
    if (p.parent) throw new Error('Alt projenin alt projesi olmaz');
    const folder = await createPartFolder(p.folder, name, partsOf(state.projects, id));
    return { id: apply({ type: 'project/add-part', id, name, folder }), folder };
  });

  const mustTest = (p, testId) => {
    const t = testId ? p.tests.find((x) => x.id === testId) : null;
    if (testId && !t) throw new Error('Test bulunamadı');
    return t;
  };

  handle('project:scan', async (id) => {
    if (!anyProject(id).folder) return { exists: false, sections: Object.fromEntries(PROJECT_SECTIONS.map((s) => [s.key, []])), tests: {} };
    const p = mustProject(id);
    const parts = partsOf(state.projects, id).map((x) => x.folder);
    return { ...(await scanProject(p.folder, p.tests, parts)), misplaced: !!p.parent && partMisplaced(mustProject(p.parent).folder, p.folder) };
  });

  handle('project:move-part', async (id) => {
    const p = mustProject(id);
    const folder = await movePartFolder(mustProject(p.parent).folder, p.folder);
    apply({ type: 'project/update', id, patch: { folder } });
    return { folder };
  });

  // The Excel forms to fill in before a test: which there are, and making them.
  const blankForms = async () => {
    const root = templatesRoot();
    if (root) await seedTestForms(root, process.resourcesPath).catch((err) => console.error('forms', err));
    return listTestForms(root);
  };
  // params: the usual control text; risk: what the risk analysis asks for.
  handle('project:test-forms', async () => {
    const forms = await blankForms();
    const f = forms.find((x) => x.id === RISK.id);
    return { forms, params: await readParams(templatesRoot()), risk: f ? await readRiskForm(await readForm(f)) : null };
  });
  handle('project:save-params', async (text) => {
    const root = templatesRoot();
    if (!root) throw new Error('Şablon klasörü bulunamadı. Ayarlar › Projeler’den bir klasör seç.');
    await writeParams(root, String(text));
    keepTemplatesRoot(root);
  });
  handle('project:reveal', async ({ id, section, name }) => {
    const file = sectionFile(mustProject(id).folder, section, name);
    await fs.promises.access(file);
    shell.showItemInFolder(file);
  });
  const formFacts = (p) => {
    const home = forReport(p, state.projects);
    return {
      code: titleFacts(home.name).code || home.name,
      title: home.name,
      customer: projectCustomer(p.parent ? mustProject(p.parent) : p, customers()),
      engineer: state.settings.engineer,
      instruments: p.instruments.map((x) => state.instruments.find((i) => i.id === x)).filter(Boolean),
    };
  };
  const readForm = (f) => fs.promises.readFile(path.join(templatesRoot(), FORMS_FOLDER, f.name));
  // Written over the one of before, which goes to the Recycle Bin if the user
  // may have changed it since.
  const written = new Map();
  const putForm = async (file, bytes) => {
    const old = await fs.promises.readFile(file).catch(() => null);
    if (old && !old.equals(bytes) && written.get(file) !== hash(old)) await shell.trashItem(file);
    await fs.promises.writeFile(file, bytes).catch((err) => {
      throw new Error(['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? `“${path.basename(file)}” şu an açık; kapatıp tekrar dene.` : err.message);
    });
    written.set(file, hash(bytes));
  };
  const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
  // want: [{ form, testId }]; testId for the follow-up form of each test. Made
  // in their own folder, and all of them in one PDF to print.
  handle('project:make-forms', async ({ id, want, engineer }) => {
    const p = mustProject(id);
    const forms = await blankForms();
    if (!(await scanProject(p.folder)).exists) throw new Error('Proje klasörü bulunamadı');
    if (engineer !== undefined && engineer !== state.settings.engineer) apply({ type: 'settings/update', patch: { engineer } });
    const dir = sectionDir(p.folder, 'once');
    await fs.promises.mkdir(dir, { recursive: true });
    const facts = { ...formFacts(p), paper: true };
    const usual = await readParams(templatesRoot());
    const made = [];
    for (const { form, testId } of want) {
      const f = forms.find((x) => x.id === form);
      if (!f) throw new Error('Form şablonu bulunamadı');
      const t = mustTest(p, testId);
      const bytes = await readForm(f);
      const own = p.once[`${form}|${testId ?? ''}`] ?? {};
      const more =
        form === RISK.id
          ? { risk: { ...riskKnown(await readRiskForm(bytes), riskJob(p, { ...facts, today: todayStr() })), ...p.risk } }
          : { test: { ...t, ...own }, params: own.params ?? paramsText(usual, t) };
      const r = await fillTestForm(bytes, { ...facts, ...more });
      const name = `${onceName(f, t && folderSafe(t.name))}.xlsx`;
      await putForm(path.join(dir, name), r.bytes);
      made.push(name);
    }
    try {
      await formsToPdf(made.map((n) => path.join(dir, n)), path.join(dir, PRINT_FILE));
      return { made, pdf: PRINT_FILE };
    } catch (err) {
      return { made, pdfError: err.message };
    }
  });
  // The device list in Excel among the filled-in forms, as many sheets as needed.
  const syncDevices = async (p) => {
    const forms = await blankForms();
    const [own, follow] = await Promise.all(['cihaz', 'takip'].map((id) => forms.find((x) => x.id === id)).map((f) => f && readForm(f)));
    const blank = await deviceForm(own, follow);
    if (!blank) return { none: true };
    if (!(await scanProject(p.folder)).exists) return { none: true };
    const dir = sectionDir(p.folder, 'form');
    const facts = formFacts(p);
    const names = [];
    for (let rest = facts.instruments; rest.length; ) {
      const r = await fillTestForm(blank, { ...facts, instruments: rest });
      if (r.left >= rest.length) break;
      names.push(`${DEVICE_FILE}${names.length ? ` ${names.length + 1}` : ''}.xlsx`);
      await fs.promises.mkdir(dir, { recursive: true });
      await putForm(path.join(dir, names.at(-1)), r.bytes);
      rest = r.left ? rest.slice(-r.left) : [];
    }
    for (const x of await listForms(p.folder)) if (x.name.startsWith(DEVICE_FILE) && !names.includes(x.name)) await shell.trashItem(path.join(dir, x.name));
    return { names };
  };
  handle('project:device-list', (id) => syncDevices(mustProject(id)));
  // The filled-in forms chosen, in that order, in one PDF: { name, pages }.
  handle('project:join-forms', async ({ id, names }) => {
    const p = mustProject(id);
    if (!names?.length) throw new Error('Birleştirilecek belge seçilmedi');
    const work = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xloer-pdf-'));
    try {
      const parts = [];
      for (const [i, name] of names.entries()) {
        const file = sectionFile(p.folder, 'form', name);
        const pdf = path.join(work, `${i}.pdf`);
        try {
          if (/\.pdf$/i.test(name)) parts.push(await fs.promises.readFile(file));
          else if (/\.xlsx$/i.test(name)) {
            await formsToPdf([file], pdf);
            parts.push(await fs.promises.readFile(pdf));
          } else if (/\.docx?$/i.test(name)) {
            await wordToPdf(file, pdf);
            parts.push(await fs.promises.readFile(pdf));
          } else if (/\.(jpe?g|png)$/i.test(name)) {
            const image = nativeImage.createFromPath(file);
            if (image.isEmpty()) throw new Error('resim açılamadı');
            parts.push(Buffer.from(makePdf([image.toJPEG(88)])));
          } else throw new Error('bu dosya türü PDF’e çevrilemiyor');
          // Each is tried alone, so that a bad one is told by its name.
          mergePdfs([parts.at(-1)]);
        } catch (err) {
          throw new Error(`${name}: ${err.message}`);
        }
      }
      const { bytes, pages } = mergePdfs(parts);
      const { code } = formFacts(p);
      const name = `${JOINED_FILE} - ${folderSafe(code)}${p.parent ? ` - ${folderSafe(p.name)}` : ''}.pdf`;
      await putForm(path.join(sectionDir(p.folder, 'form'), name), bytes);
      return { name, pages };
    } finally {
      await fs.promises.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });
  handle('template:pick-forms', async (_arg, win) => {
    const root = templatesRoot();
    if (!root) throw new Error('Şablon klasörü bulunamadı. Ayarlar › Projeler’den bir klasör seç.');
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Takip formunu, risk analizini ve kontrol listelerini seç', filters: [{ name: 'Excel formları', extensions: ['xlsx'] }], properties: ['openFile', 'multiSelections'] });
    if (canceled) return { added: [], failed: [] };
    const r = await addTestForms(root, filePaths);
    keepTemplatesRoot(root);
    return r;
  });

  // ---- M-Files
  const mf = (op, more = {}, wait) => askMfiles({ op, vault: state.settings.mfilesVault, type: MF_TYPE, home: MF_CLASS, title: MF_TITLE, link: 'İlgili Proje', ...more }, { wait });
  // One window of M-Files at a time.
  let mfOpen = false;
  const withWindow = async (fn) => {
    if (mfOpen) throw new Error('M-Files penceresi zaten açık; önce onu tamamla ya da kapat');
    mfOpen = true;
    try {
      return await fn();
    } finally {
      mfOpen = false;
    }
  };
  const HOUR = 3600000;
  const cardOf = ({ id, url, props }) => ({ id, url, at: Date.now(), props: props.map(({ name, value }) => ({ name, value })) });
  handle('mfiles:state', () => mf('state'));
  // Opens M-Files' own window; { cancelled } or { card, title, missing }.
  handle('mfiles:new', async (values) => {
    const known = MF_FIELDS.flatMap((f) => (typeof values?.[f.name] === 'string' && values[f.name].trim() ? [{ name: f.name, value: values[f.name].trim() }] : []));
    const r = await withWindow(() => mf('new', { values: known }, HOUR));
    return r.cancelled ? r : { card: cardOf(r), title: valueOf(r.props, MF_TITLE), missing: r.missing };
  });
  const codeIn = (name) => {
    const { code } = titleFacts(name);
    if (!code) throw new Error('Proje kodu bulunamadı; kod “P26-” gibi başlamalı');
    return code;
  };
  handle('mfiles:find', async (text) => {
    const r = await mf('read', { code: codeIn(text) }, 120000);
    return { card: cardOf(r), title: valueOf(r.props, MF_TITLE) };
  });
  handle('mfiles:load', async (id) => {
    const p = mustProject(id);
    const card = cardOf(await mf('read', { code: codeIn(p.name) }, 120000));
    const { customer, info } = factsFrom(card.props);
    apply({ type: 'project/update', id, patch: { mfiles: card, ...(customer && { customer }), info } });
    return { card };
  });
  // Uploads a report by M-Files' own window; its number comes back from there.
  handle('mfiles:report', async ({ id, name, kind }) => {
    const p = mustProject(id);
    const { cls, no } = MF_REPORT[kind] ?? {};
    if (!cls) throw new Error('Önce bir rapor türü seç');
    const file = sectionFile(p.folder, 'rapor', name);
    await fs.promises.access(file);
    const code = codeIn((p.parent ? mustProject(p.parent) : p).name);
    const r = await withWindow(() => mf('report', { code, class: cls, file, values: [{ name: 'Hazırlama Tarihi', value: todayStr() }] }, HOUR));
    if (r.cancelled) return r;
    const number = valueOf(r.props, no) || valueOf(r.props, 'Rapor No');
    if (number) apply({ type: 'project/update', id, patch: { info: { reportNo: number } } });
    apply({ type: 'project/sent', id, place: 'mfiles', folder: '' });
    return { number };
  });
  // The forms' PDF. Its class is the user's to choose in M-Files' window; the
  // one chosen last is offered next time.
  handle('mfiles:forms', async ({ id, name }) => {
    const p = mustProject(id);
    const file = sectionFile(p.folder, 'form', name);
    await fs.promises.access(file);
    const code = codeIn((p.parent ? mustProject(p.parent) : p).name);
    const r = await withWindow(() => mf('document', { code, class: state.settings.mfilesFormClass, like: 'Rapor', file, values: [{ name: 'Hazırlama Tarihi', value: todayStr() }] }, HOUR));
    if (r.cancelled) return r;
    const cls = r.props.find((x) => x.id === 100)?.value;
    if (cls && cls !== state.settings.mfilesFormClass) apply({ type: 'settings/update', patch: { mfilesFormClass: cls } });
    apply({ type: 'project/sent', id, place: 'forms', folder: '' });
    return { cls };
  });
  handle('mfiles:open', async (id) => {
    const { mfiles } = mustProject(id);
    if (!mfiles?.url) throw new Error('Önce bilgileri M-Files’tan yükle');
    await shell.openExternal(mfiles.url);
  });

  handle('project:add-test', async ({ id, test }) => {
    const p = mustProject(id);
    const folder = await createTestFolders(p.folder, test.name, p.tests);
    return { testId: apply({ type: 'project/add-test', id, test: { ...test, folder } }), folder };
  });

  handle('project:add-files', ({ id, section, files, testId, group }) => {
    const p = mustProject(id);
    return addFiles(p.folder, section, files, mustTest(p, testId), group);
  });

  handle('project:pick-files', async ({ id, section, testId, group }, win) => {
    const p = mustProject(id);
    const images = { name: 'Fotoğraflar', extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic'] };
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: `${groupOf(group)?.label ?? sectionOf(section)?.label ?? 'Proje'}: eklenecek dosyaları seç`,
      ...(section === 'foto' && { filters: [images, { name: 'Tüm dosyalar', extensions: ['*'] }] }),
      properties: ['openFile', 'multiSelections'],
    });
    return canceled ? { added: [], failed: [] } : addFiles(p.folder, section, filePaths, mustTest(p, testId), group);
  });

  // A file, a section's folder, or the project's folder.
  handle('project:open', async ({ id, section, name, testId, group }) => {
    const p = mustProject(id);
    const t = mustTest(p, testId);
    await openPath(name ? sectionFile(p.folder, section, name, t, group) : section ? sectionDir(p.folder, section, t, group) : p.folder);
  });

  // A small picture of a photo, as a data: URL; null when Windows has none.
  handle('project:thumb', async ({ id, section, name, testId, group }) => {
    const p = mustProject(id);
    const file = sectionFile(p.folder, section, name, mustTest(p, testId), group);
    const image = await nativeImage.createThumbnailFromPath(file, { width: 320, height: 240 }).catch(() => null);
    return { url: image && !image.isEmpty() ? `data:image/jpeg;base64,${image.toJPEG(80).toString('base64')}` : null };
  });

  // First and last day in the test photos: { all, tests: { <id>: [first, last] } }.
  const testDays = async (p) => {
    const scan = await scanProject(p.folder, p.tests);
    const out = { all: null, tests: {} };
    const span = (days) => (days.length ? [days.reduce((a, b) => (a < b ? a : b)), days.reduce((a, b) => (a > b ? a : b))] : null);
    const picture = (f) => /\.(jpe?g|png|heic|webp|bmp|tiff?)$/i.test(f.name);
    const read = (files, at) => Promise.all(files.filter((f) => !f.dir && picture(f)).map((f) => photoDay(at(f)).catch(() => null))).then((l) => l.filter(Boolean));
    const all = await read(scan.sections.foto, (f) => sectionFile(p.folder, 'foto', f.name));
    for (const t of p.tests) {
      const days = [];
      for (const g of TEST_GROUPS.filter((x) => x.section === 'foto')) days.push(...(await read(scan.tests[t.id][g.key], (f) => sectionFile(p.folder, 'foto', f.name, t, g.key))));
      out.tests[t.id] = span(days);
      all.push(...days);
    }
    out.all = span(all);
    return out;
  };
  const customers = () => knownCustomers(state);
  handle('project:days', async (id) => ({ days: await testDays(mustProject(id)) }));

  // The phone's page: which projects there are, and the forms it sends.
  phone = createPhone({
    file: path.join(app.getPath('userData'), 'telefon.json'),
    src: path.join(here, '..'),
    host: process.env.XLOER_PHONE_HOST || null,
    look: async (open) => {
      // What was asked for on the computer waits for the phone a few minutes.
      const focus = phoneFocus && Date.now() - phoneFocus.at < 180000 ? phoneFocus : null;
      const top = (id) => {
        const p = state.projects.find((x) => x.id === id);
        return p?.parent ?? p?.id;
      };
      const near = new Set([open, phoneCurrent, focus?.id].map(top).filter(Boolean));
      const forms = {};
      for (const p of state.projects.filter((x) => x.folder && near.has(x.parent ?? x.id))) {
        forms[p.id] = [...new Set((await listForms(p.folder)).map((f) => doneFormOf(f.name)?.key).filter(Boolean))];
      }
      return {
        theme: state.settings.theme,
        palette: state.settings.palette,
        focus,
        current: near.has(top(phoneCurrent)) ? phoneCurrent : null,
        projects: state.projects
          .filter((x) => !x.parent && x.folder && x.status !== 'cancelled')
          .map((x) => ({ id: x.id, name: x.name, year: projectYear(x), at: x.createdAt, parts: partsOf(state.projects, x.id).filter((q) => q.status !== 'cancelled').map((q) => ({ id: q.id, name: q.name })) }))
          .sort((a, b) => b.year - a.year || b.at - a.at),
        forms,
      };
    },
    save: async (id, form, pages) => {
      const name = await writeForm(mustProject(id).folder, form, makePdf(pages));
      if (phoneFocus?.id === id && phoneFocus.form === form) phoneFocus = null;
      sendAll('phone:saved', { id, form, name });
      return name;
    },
  });
  const phoneState = () => ({ on: phone.on(), seen: phone.seen(), links: phone.links() });
  handle('phone:state', phoneState);
  handle('phone:current', (id) => {
    phoneCurrent = typeof id === 'string' ? id : null;
  });
  handle('phone:focus', (at) => {
    phoneFocus = at ? { id: mustProject(at.id).id, form: at.form, at: Date.now() } : null;
    return phoneState();
  });
  handle('phone:start', async () => {
    await phone.start();
    return phoneState();
  });
  handle('phone:stop', async () => {
    await phone.stop();
    return phoneState();
  });

  // Scanned pages (JPEG) of a form, into one PDF.
  handle('project:scan-form', async ({ id, form, pages }) => ({ name: await writeForm(mustProject(id).folder, form, makePdf(pages)) }));
  handle('project:add-forms', ({ id, form, files }) => addForms(mustProject(id).folder, form, files));
  // Pictures the window cannot read itself (HEIC, TIFF).
  handle('project:decode', async (file) => {
    const pic = await loadPicture(file);
    if (!pic) throw new Error('Resim açılamadı');
    return { url: `data:image/${pic.ext};base64,${pic.data.toString('base64')}` };
  });

  // The report as last saved in Word, to a PDF of the same name beside it.
  handle('project:pdf', async ({ id, name }) => {
    const p = mustProject(id);
    if (!/\.docx?$/i.test(name)) throw new Error('Yalnız Word dosyası PDF’e çevrilir');
    const pdf = name.replace(/\.docx?$/i, '.pdf');
    await wordToPdf(sectionFile(p.folder, 'rapor', name), sectionFile(p.folder, 'rapor', pdf));
    return { name: pdf };
  });

  // Copies the project to the server and M-Files' folder, whichever are chosen:
  // first what would happen, for the user to decide, then the copying.
  const sentFile = () => path.join(app.getPath('userData'), 'aktarim.json');
  let sending = false;
  const placesToSend = () => {
    const places = [['server', 'Sunucu', state.settings.serverDir], ['mfiles', 'M-Files klasörü', state.settings.mfilesDir]].filter(([, , dir]) => dir);
    if (!places.length) throw new Error('Önce Ayarlar › Projeler’den sunucu klasörünü seç');
    return places;
  };
  const readSent = () => fs.promises.readFile(sentFile(), 'utf8').then(JSON.parse).catch(() => ({}));
  handle('project:send-plan', async (id) => {
    const p = mustProject(id);
    if (!(await scanProject(p.folder)).exists) throw new Error('Proje klasörü bulunamadı');
    const sent = await readSent();
    const plans = [];
    for (const [key, label, dir] of placesToSend()) {
      try {
        const to = await placeThere(dir, p);
        plans.push({ key, label, folder: to, ...(await planSend(p.folder, to, sent[to])) });
      } catch (err) {
        plans.push({ key, label, error: err.message });
      }
    }
    return { plans };
  });
  // folders: { <place>: folder } as shown in the plan; decide: { <place>: {
  // <file>: choice } }; clear: take data and photos off this computer after.
  handle('project:send', async ({ id, folders = {}, decide = {}, clear = false }) => {
    const p = mustProject(id);
    if (sending) throw new Error('Bir aktarma sürüyor; bitmesini bekle');
    if (!(await scanProject(p.folder)).exists) throw new Error('Proje klasörü bulunamadı');
    sending = true;
    try {
      const sent = await readSent();
      const results = [];
      for (const [key, label, dir] of placesToSend().filter(([k]) => folders[k])) {
        try {
          const to = await placeThere(dir, p);
          if (to !== folders[key]) throw new Error('Hedef klasör bu arada değişti; aktarmayı yeniden başlat');
          sent[to] ??= {};
          const r = await sendFolder(p.folder, to, sent[to], decide[key]);
          const done = !r.failed.length && !r.conflicts.length;
          if (done) apply({ type: 'project/sent', id, place: key, folder: to });
          results.push({ key, label, folder: to, ...r });
          if (done && clear && key === 'server') {
            const inside = [p, ...partsOf(state.projects, id)].flatMap((x) => ['data', 'foto'].map((s) => path.relative(p.folder, sectionDir(x.folder, s)))).filter((d) => d && !d.startsWith('..') && !path.isAbsolute(d));
            const cleared = await clearSent(p.folder, to, inside, (file) => shell.trashItem(file));
            if (cleared.count) apply({ type: 'project/sent', id, cleared: true });
            results.at(-1).cleared = cleared;
          }
        } catch (err) {
          results.push({ key, label, error: err.message });
        }
      }
      await fs.promises.writeFile(sentFile(), JSON.stringify(sent));
      return { results };
    } finally {
      sending = false;
    }
  });
  handle('project:open-server', async (id) => {
    const p = mustProject(id);
    const { folder } = (p.parent ? mustProject(p.parent) : p).sent.server ?? {};
    if (!folder) throw new Error('Bu proje sunucuya aktarılmadı');
    await openPath(folder);
  });

  // Fills in the kind's Word template: a draft, in the project's RAPOR folder.
  // parts: its sub-projects that go into the same report.
  handle('project:report', async ({ id, parts = [] }) => {
    const p = mustProject(id);
    const joined = partsOf(state.projects, id).filter((x) => parts.includes(x.id));
    const all = [p, ...joined];
    const kind = REPORT_KINDS.find((k) => k.id === p.report);
    if (!kind) throw new Error('Önce bir rapor türü seç');
    const template = await newestTemplate(templatesRoot(), kind.id);
    if (!template) throw new Error(`“${kind.label}” için Word şablonu (.docx) yok. Ayarlar › Rapor şablonları’ndan yükle.`);
    const scans = await Promise.all(all.map((x) => scanProject(x.folder, x.tests)));
    if (scans.some((s) => !s.exists)) throw new Error('Proje klasörü bulunamadı');
    const spans = (await Promise.all(all.map(testDays))).map((d) => d.all).filter(Boolean).flat().sort();
    const project = forReport(p, state.projects, joined);
    const folderOf = (test) => all.find((x) => x.tests.some((t) => t.id === test.id)).folder;
    const { bytes, gaps, warnings } = await buildReport({
      template: await fs.promises.readFile(template),
      project: { ...project, info: reportInfo(project, spans.length ? [spans[0], spans.at(-1)] : null, customers()) },
      instruments: project.instruments.map((x) => state.instruments.find((i) => i.id === x)).filter(Boolean),
      files: Object.assign({}, ...scans.map((s) => s.tests)),
      pathOf: (test, group, name) => sectionFile(folderOf(test), groupOf(group).section, name, test, group),
      loadPicture,
      disclaimer: (await readTexts(templatesRoot())).disclaimer,
    });
    // Only what stands under a test goes into the report.
    for (const [i, s] of scans.entries()) {
      for (const [key, label] of [['foto', 'FOTO'], ['data', 'DATA']]) {
        const loose = s.sections[key]?.length ?? 0;
        if (loose) warnings.push(`${all[i].name}: ${label} klasöründe hiçbir teste bağlı olmayan ${loose} dosya/klasör var; rapora girmedi.`);
      }
    }
    const dir = sectionDir(p.folder, 'rapor');
    await fs.promises.mkdir(dir, { recursive: true });
    return { name: await writeNew(dir, reportFileName(p.parent ? { ...p, name: [titleFacts(project.name).code, p.name].filter(Boolean).join(' ') } : p, kind), bytes), gaps, warnings };
  });

  // Next to the projects unless chosen in Ayarlar. Kept in the settings from
  // the first use, so a new projects folder does not leave the templates behind.
  const keepTemplatesRoot = (root) => {
    if (state.settings.templatesDir !== root) apply({ type: 'settings/update', patch: { templatesDir: root } });
  };

  handle('template:scan', async () => ({ kinds: await scanTemplates(templatesRoot()), texts: (await readTexts(templatesRoot())).tests }));

  handle('template:pick-texts', async (_arg, win) => {
    const root = templatesRoot();
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Hazır test metinlerini seç', filters: [{ name: 'Test metinleri', extensions: ['json'] }], properties: ['openFile'] });
    if (canceled) return { added: null };
    const r = await addTexts(root, filePaths[0]);
    keepTemplatesRoot(root);
    return r;
  });

  handle('template:pick-files', async ({ kind, part }, win) => {
    const root = templatesRoot();
    await makeTemplateDir(root, kind, part);
    keepTemplatesRoot(root);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: part === 'sablon' ? 'Rapor şablonunu seç' : 'Örnek raporları seç',
      filters: [{ name: 'Word ve PDF', extensions: ['docx', 'dotx', 'doc', 'pdf'] }, { name: 'Tüm dosyalar', extensions: ['*'] }],
      properties: ['openFile', 'multiSelections'],
    });
    return canceled ? { added: [], failed: [] } : addTemplates(root, kind, part, filePaths);
  });

  // A file, or the folder of that part.
  handle('template:open', async ({ kind, part, name }) => {
    const root = templatesRoot();
    if (name) return openPath(templateFile(root, kind, part, name));
    const dir = await makeTemplateDir(root, kind, part);
    keepTemplatesRoot(root);
    await openPath(dir);
  });
}
