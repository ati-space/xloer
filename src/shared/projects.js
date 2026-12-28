// Projects: what a project folder holds and how it is named. The files stay in
// that folder on the computer (src/main/projects.js); the state only keeps
// where it is.

// One tab each on the project screen; path: the folder inside the project.
export const PROJECT_SECTIONS = [
  { key: 'teklif', label: 'Teklif', path: ['TEKLİF'], hint: 'Teklif dosyalarını buraya ekle.' },
  { key: 'fikstur', label: 'Fikstür', path: ['FİKSTÜR'], hint: 'Fikstür çizimlerini ve dosyalarını buraya ekle.' },
  { key: 'data', label: 'Data', path: ['TEST', 'DATA'], hint: 'Test verilerini buraya ekle.' },
  { key: 'foto', label: 'Foto', path: ['TEST', 'FOTO'], hint: 'Test fotoğraflarını buraya ekle.' },
  // optional: a project is complete without it.
  { key: 'once', label: 'Test öncesi', path: ['TEST', 'TEST ÖNCESİ BELGELER'], hint: '', optional: true },
  { key: 'form', label: 'Formlar', path: ['TEST', 'TEST TAKİP FORMLARI'], hint: '' },
  { key: 'rapor', label: 'Rapor', path: ['RAPOR'], hint: 'Bu projenin raporlarını buraya ekle.' },
];

// "Alt proje": a project of its own inside another one's folder, for one of its
// test groups. It has its own data, photos, devices, forms and report; the
// offer and the fixtures are the main project's.
const SHARED = ['teklif', 'fikstur'];
export const sectionsOf = (project) => (project.parent ? PROJECT_SECTIONS.filter((s) => !SHARED.includes(s.key)) : PROJECT_SECTIONS);
export const partsOf = (projects, id) => projects.filter((p) => p.parent === id);

// The forms filled in by hand for every test, in this order; each is scanned
// into a PDF named after it in that section's folder.
export const FORMS = [
  { key: 'kabul', label: 'Numune kabul', file: 'NUMUNE KABUL' },
  { key: 'risk', label: 'İş öncesi risk analizi', file: 'İŞ ÖNCESİ RİSK ANALİZİ' },
  { key: 'kontrol', label: 'Kontrol listesi', file: 'KONTROL LİSTESİ' },
  { key: 'cihaz', label: 'Cihaz listesi', file: 'CİHAZ LİSTESİ' },
  { key: 'takip', label: 'Çalışma takip formu', file: 'ÇALIŞMA TAKİP FORMU' },
];
// The form a file in that folder is, by its name, or null.
export const formOf = (name) => FORMS.find((f) => name.toLocaleUpperCase('tr').startsWith(f.file)) ?? null;
// One prepared here in Excel still has to be filled in by hand and signed; the
// form is there once its scan is.
// The device list alone needs neither.
export const isPrepared = (name) => !!formOf(name) && formOf(name).key !== 'cihaz' && /\.xlsx$/i.test(name);
// The device list Xloer keeps in step with the project's devices.
export const DEVICE_FILE = 'CİHAZ LİSTESİ (OTOMATİK)';
// The filled-in forms in one PDF, as they go to M-Files.
export const JOINED_FILE = 'TEST FORMLARI';
export const isJoined = (name) => new RegExp(`^${JOINED_FILE} - .*\\.pdf$`, 'i').test(name);
export const PRINT_FILE = 'YAZDIRILACAK BELGELER.pdf';
export const doneFormOf = (name) => (isPrepared(name) ? null : formOf(name));

// Where a project stands; set by hand, and 'done' also by itself.
export const PROJECT_STATUSES = [
  { id: 'active', label: 'Devam ediyor', group: 'Devam eden', icon: 'restore' },
  { id: 'waiting', label: 'Beklemede', group: 'Beklemede', icon: 'calendar' },
  { id: 'done', label: 'Tamamlandı', group: 'Tamamlanan', icon: 'completed' },
  { id: 'cancelled', label: 'İptal', group: 'İptal', icon: 'x' },
];

// Data and photos are kept per test, each test in a folder of its own in
// TEST/DATA and TEST/FOTO. path: the folder inside the test's.
export const TEST_GROUPS = [
  { key: 'veri', section: 'data', label: 'Test verisi', path: [], hint: 'Grafikler ve ölçüm dosyaları. Resim olanlar rapora girer.' },
  { key: 'profil', section: 'data', label: 'Test profili', path: ['PROFİL'], hint: 'Uygulanan profilin grafiği; prosedürün altına girer.' },
  { key: 'once', section: 'foto', label: 'Test öncesi', path: ['TEST ÖNCESİ'], hint: 'Testten önce çekilen fotoğraflar.' },
  { key: 'duzenek', section: 'foto', label: 'Test düzeneği', path: ['TEST DÜZENEĞİ'], hint: 'Kurulum fotoğrafları; testin kendi bölümüne girer.' },
  { key: 'sonra', section: 'foto', label: 'Test sonrası', path: ['TEST SONRASI'], hint: 'Testten sonra çekilen fotoğraflar.' },
];
export const groupOf = (key) => TEST_GROUPS.find((g) => g.key === key) ?? null;

// What a report needs to know about a project besides its tests and equipment.
// must: left empty, the draft shows a marked [gap] in its place; else "-".
export const REPORT_FIELDS = [
  { key: 'reportNo', label: 'Rapor numarası', must: true, hint: 'ör. AR26-0000-0' },
  { key: 'orderNo', label: 'İstek numarası', must: true, hint: 'ör. TEST260101XXX01REV0' },
  { key: 'customer', label: 'Müşterinin adı / adresi', must: true, wide: true },
  { key: 'sample', label: 'Numunenin adı ve tarifi', must: true },
  { key: 'model', label: 'Modeli / tipi', must: true },
  { key: 'trade', label: 'Ticari ismi' },
  { key: 'serial', label: 'Seri numarası', must: true },
  { key: 'size', label: 'Numune ebatları', must: true, hint: 'ör. 100x50x30 mm' },
  { key: 'cls', label: 'Sınıf' },
  { key: 'category', label: 'Kategori' },
  { key: 'received', label: 'Numunenin kabul tarihi', must: true, hint: 'gg.aa.yyyy' },
  { key: 'tested', label: 'Deneyin yapıldığı tarih', must: true, hint: 'gg.aa.yyyy – gg.aa.yyyy' },
  { key: 'issued', label: 'Yayımlandığı tarih', must: true, hint: 'gg.aa.yyyy' },
  { key: 'ambient', label: 'Çevresel koşullar', must: true, hint: 'ör. (23±2) °C ve (45±5) %rh' },
  { key: 'uncertainty', label: 'Ölçüm belirsizliği' },
  { key: 'attendees', label: 'Teste katılanlar' },
  { key: 'responsible', label: 'Deney sorumlusu', must: true },
  { key: 'remarks', label: 'Açıklamalar', wide: true },
];

// Drafts carry this in their file name; one alone does not finish a project.
export const DRAFT_MARK = 'TASLAK';

export const REPORT_KINDS = [
  { id: 'akredite', label: 'Akredite Rapor', lang: 'Türkçe', folder: 'AKREDİTE RAPOR' },
  { id: 'akredite-olmayan', label: 'Akredite Olmayan Rapor', lang: 'Türkçe', folder: 'AKREDİTE OLMAYAN RAPOR' },
  { id: 'accredited', label: 'Accredited Report', lang: 'English', folder: 'ACCREDITED REPORT' },
  { id: 'non-accredited', label: 'Non-Accredited Report', lang: 'English', folder: 'NON-ACCREDITED REPORT' },
];

// What reports are made from, per kind and shared by every
// project: <templates folder>/<kind>/ŞABLON and /ÖRNEKLER.
export const TEMPLATES_FOLDER = 'RAPOR ŞABLONLARI';
// The laboratory's usual procedure and result texts per test, in that folder.
export const TEXTS_FILE = 'TEST METİNLERİ.json';
// The laboratory's device list there; read when there are no devices yet.
export const INSTRUMENTS_FILE = 'CİHAZLAR.xlsx';
// The empty Excel forms there: the follow-up form and the machines' checklists.
export const FORMS_FOLDER = 'FORMLAR';
export const TEMPLATE_PARTS = [
  { key: 'sablon', label: 'Şablon', folder: 'ŞABLON', hint: 'Bu türün boş rapor şablonunu buraya yükle.' },
  { key: 'ornek', label: 'Örnek raporlar', folder: 'ÖRNEKLER', hint: 'Daha önce hazırlanmış, bitmiş raporları buraya yükle.' },
];

export const reportLang = (kind) => (REPORT_KINDS.find((k) => k.id === kind)?.lang === 'English' ? 'en' : 'tr');

export const sectionOf = (key) => PROJECT_SECTIONS.find((s) => s.key === key) ?? null;

// The name as Windows accepts it in a folder name ('' when nothing is left).
export function folderSafe(name) {
  return String(name ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .replace(/[. ]+$/, '');
}

// ---------------------------------------------------------------- projects already on the computer

const CODE = /^P(\d{2})-\d{1,5}-\d{1,5}/i;
// Numbers once put before folder names ("12. P26-…") are not part of the name.
export const cleanProjectName = (name) => String(name).replace(/^\d{1,3}[.)](\s+|(?=P\d{2}-))/i, '').trim();
export const hasProjectCode = (name) => CODE.test(cleanProjectName(name));
// 2026 for "P26-…", else null.
export const codeYear = (name) => (hasProjectCode(name) ? 2000 + Number(CODE.exec(cleanProjectName(name))[1]) : null);
// 2025 for "2025" or "2025 PROJELERİ", else null.
export function yearIn(name) {
  const m = /(?:^|\D)(20\d\d)(?!\d)/.exec(String(name));
  return m ? Number(m[1]) : null;
}
// What may be listed and opened as a report.
export const isReportFile = (name) => /\.(pdf|docx?)$/i.test(name) && !/^~\$/.test(name);

const split = (dir) => String(dir ?? '').replace(/[\\/]+$/, '').split(/[\\/]+/);
const YEAR = /^20\d\d$/;
export const isYearPlace = (dir) => YEAR.test(split(dir).at(-1));
// The year a project belongs to: the one it was found under, else its year
// folder's, else the one it was made in.
export function projectYear(p) {
  if (p.year) return p.year;
  const place = split(p.folder).at(-2) ?? '';
  return YEAR.test(place) ? Number(place) : new Date(p.createdAt).getFullYear();
}
// The folder of that year beside this one; the same folder if it is not a year's.
export const siblingYear = (dir, year) => (isYearPlace(dir) ? [...split(dir).slice(0, -1), String(year)].join('\\') : dir);
// A folder named after a year that is over gives way to this year's beside it.
export function placeForYear(dir, year) {
  return Number(split(dir).at(-1)) < year ? siblingYear(dir, year) : dir;
}
