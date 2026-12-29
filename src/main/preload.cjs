// The only bridge between the windows and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

function listen(channel, cb) {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

// Dropped or picked files by their paths. What another program hands over
// without a file on the disk (an attachment, say) is told by its name.
async function sendFiles(channel, at, files) {
  const paths = files.map((f) => webUtils.getPathForFile(f));
  const r = await ipcRenderer.invoke(channel, { ...at, files: paths.filter(Boolean) });
  const none = files.filter((_f, i) => !paths[i]).map((f) => ({ name: f.name, error: 'bu programdan doğrudan alınamıyor; önce bilgisayara kaydet' }));
  return r.ok ? { ...r, failed: [...r.failed, ...none] } : r;
}

contextBridge.exposeInMainWorld('xloer', {
  platform: process.platform,
  getState: () => ipcRenderer.invoke('state:get'),
  dispatch: (action) => ipcRenderer.invoke('dispatch', action),
  onState: (cb) => listen('state:changed', cb),
  onNavigate: (cb) => listen('nav', cb),
  takePendingNav: () => ipcRenderer.invoke('nav:take'),
  openTask: (id) => ipcRenderer.invoke('app:open-task', id),
  showMain: () => ipcRenderer.invoke('app:show-main'),
  importCsv: () => ipcRenderer.invoke('data:import-csv'),
  exportJson: () => ipcRenderer.invoke('data:export-json'),
  // { ok, name, count }: the invoices with these ids, saved as an Excel file.
  exportInvoices: (ids, name) => ipcRenderer.invoke('invoice:export', { ids, name }),
  openExport: () => ipcRenderer.invoke('invoice:open-export'),
  importJson: () => ipcRenderer.invoke('data:import-json'),
  openDataDir: () => ipcRenderer.invoke('data:open-dir'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  notices: () => ipcRenderer.invoke('app:notices'),
  copyRich: (content) => ipcRenderer.invoke('clipboard:write', content),
  // The phone as camera; each replies { on, seen, links: [{ name, url }] }.
  phone: {
    // at: { id, form } the phone should open, or null.
    focus: (at) => ipcRenderer.invoke('phone:focus', at),
    state: () => ipcRenderer.invoke('phone:state'),
    // The project open on this computer; the page on the phone follows it.
    current: (id) => ipcRenderer.invoke('phone:current', id),
    start: () => ipcRenderer.invoke('phone:start'),
    stop: () => ipcRenderer.invoke('phone:stop'),
    // { id, form, name } when a form has come from the phone.
    onSaved: (cb) => listen('phone:saved', cb),
  },
  projects: {
    // A folder chosen by the user, or null.
    pickDir: (current) => ipcRenderer.invoke('project:pick-dir', current),
    // Projects already in a folder: { root, found: [{ folder, name, year, sure, reports }] }.
    find: (current) => ipcRenderer.invoke('project:find', current),
    take: (folders) => ipcRenderer.invoke('project:import', folders),
    openReport: (id, file) => ipcRenderer.invoke('project:open-report', { id, file }),
    addPart: (id, name) => ipcRenderer.invoke('project:add-part', { id, name }),
    create: (name, root, customer) => ipcRenderer.invoke('project:create', { name, root, customer }),
    scan: (id) => ipcRenderer.invoke('project:scan', id),
    // at: { section, testId, group }; testId and group for a test's own files.
    pickFiles: (id, at) => ipcRenderer.invoke('project:pick-files', { id, ...at }),
    addFiles: (id, at, files) => sendFiles('project:add-files', { id, ...at }, files),
    rename: (id, name) => ipcRenderer.invoke('project:rename', { id, name }),
    open: (id, at, name) => ipcRenderer.invoke('project:open', { id, ...at, name }),
    thumb: (id, at, name) => ipcRenderer.invoke('project:thumb', { id, ...at, name }),
    addTest: (id, test) => ipcRenderer.invoke('project:add-test', { id, test }),
    // Makes the draft report; { name, gaps, warnings }.
    // parts: the sub-projects that go into the same report.
    report: (id, parts = []) => ipcRenderer.invoke('project:report', { id, parts }),
    // First and last day in the test photos, all together and per test.
    days: (id) => ipcRenderer.invoke('project:days', id),
    // pages: JPEG bytes of a scanned form.
    scanForm: (id, form, pages) => ipcRenderer.invoke('project:scan-form', { id, form, pages }),
    addForms: (id, form, files) => sendFiles('project:add-forms', { id, form }, files),
    decode: (file) => ipcRenderer.invoke('project:decode', webUtils.getPathForFile(file)),
    pdf: (id, name) => ipcRenderer.invoke('project:pdf', { id, name }),
    // What sending would do, per place; then the sending, with what was decided.
    sendPlan: (id) => ipcRenderer.invoke('project:send-plan', id),
    send: (id, choice) => ipcRenderer.invoke('project:send', { id, ...choice }),
    openServer: (id) => ipcRenderer.invoke('project:open-server', id),
    movePart: (id) => ipcRenderer.invoke('project:move-part', id),
    // The Excel forms filled in before a test.
    testForms: () => ipcRenderer.invoke('project:test-forms'),
    makeForms: (id, want, engineer) => ipcRenderer.invoke('project:make-forms', { id, want, engineer }),
    deviceList: (id) => ipcRenderer.invoke('project:device-list', id),
    joinForms: (id, names) => ipcRenderer.invoke('project:join-forms', { id, names }),
    // The usual text of the follow-up form's control parameters.
    saveParams: (text) => ipcRenderer.invoke('project:save-params', text),
    // Shows a file in its folder.
    reveal: (id, section, name) => ipcRenderer.invoke('project:reveal', { id, section, name }),
    pickForms: () => ipcRenderer.invoke('template:pick-forms'),
    pickTexts: () => ipcRenderer.invoke('template:pick-texts'),
    // Report templates and example reports, per kind of report.
    templates: () => ipcRenderer.invoke('template:scan'),
    pickTemplates: (kind, part) => ipcRenderer.invoke('template:pick-files', { kind, part }),
    openTemplate: (kind, part, name) => ipcRenderer.invoke('template:open', { kind, part, name }),
  },
  // Through M-Files' own desktop client, as whoever is signed in there.
  mfiles: {
    state: () => ipcRenderer.invoke('mfiles:state'),
    create: (values) => ipcRenderer.invoke('mfiles:new', values),
    find: (code) => ipcRenderer.invoke('mfiles:find', code),
    load: (id) => ipcRenderer.invoke('mfiles:load', id),
    report: (id, name, kind) => ipcRenderer.invoke('mfiles:report', { id, name, kind }),
    forms: (id, name) => ipcRenderer.invoke('mfiles:forms', { id, name }),
    open: (id) => ipcRenderer.invoke('mfiles:open', id),
  },
  // Room for the task panel: the main window grows and shrinks by it.
  win: {
    state: () => ipcRenderer.invoke('win:state'),
    grow: (by) => ipcRenderer.invoke('win:grow', by),
    shrink: (by) => ipcRenderer.invoke('win:shrink', by),
    onState: (cb) => listen('win:state', cb),
  },
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    versions: () => ipcRenderer.invoke('update:versions'),
    installVersion: (version) => ipcRenderer.invoke('update:install-version', version),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    openPage: () => ipcRenderer.invoke('update:open-page'),
    openPanel: () => ipcRenderer.invoke('update:open-panel'),
    onState: (cb) => listen('update:state', cb),
  },
});
