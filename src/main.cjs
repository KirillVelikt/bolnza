const { app, BrowserWindow, ipcMain, dialog, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const archiver = require('archiver');

let mainWindow;
const dataRoot = () => path.join(app.getPath('userData'), 'workspace');
const dbFile = () => path.join(dataRoot(), 'workspace.json');
const mediaRoot = () => path.join(dataRoot(), 'media');

const templates = [
  ['classic-green','Классика PAI',false,'#087b4b','#eaf7ef'],
  ['emerald','Изумруд',false,'#047857','#e7f7f0'],
  ['forest','Лесной',false,'#356b45','#edf5e9'],
  ['mint','Мята',false,'#168b76','#e8f8f4'],
  ['ocean','Океан',false,'#087e9b','#e7f6fa'],
  ['sky','Небо',false,'#2878b8','#eaf4fb'],
  ['blue','Медицинский синий',false,'#315eaa','#edf2fb'],
  ['navy','Темно-синий',false,'#244c77','#edf2f7'],
  ['teal','Бирюза',false,'#087f83','#e8f7f6'],
  ['aqua','Аква',false,'#1596a3','#e9f8fa'],
  ['lavender','Лаванда',false,'#7866a8','#f2effa'],
  ['violet','Фиолетовый',false,'#7051a2','#f2edfa'],
  ['berry','Ягодный',false,'#9c4775','#faeff5'],
  ['rose','Розовый',false,'#b45d79','#fbf0f3'],
  ['coral','Коралловый',false,'#c45e4e','#fff1ed'],
  ['sand','Песочный',false,'#9a7140','#faf4e9'],
  ['amber','Янтарный',false,'#a87917','#fbf6e8'],
  ['slate','Серо-синий',false,'#52677e','#eff3f7'],
  ['graphite','Графит',false,'#48545c','#eff2f3'],
  ['mono','Минимализм',false,'#45524b','#f1f4f2'],
  ['airy','Воздушный',false,'#32806d','#eff8f5'],
  ['compact','Компактный',false,'#1b7a59','#edf7f1'],
  ['soft-blue','Мягкий синий',false,'#557ca8','#f0f5fa'],
  ['sage','Шалфей',false,'#6b8060','#f0f5ed'],
  ['pro-premium','Pro · Премиум',true,'#102d48','#eaf0f6'],
  ['pro-glass','Pro · Стекло',true,'#126b72','#e8f7f8'],
  ['pro-night','Pro · Ночной',true,'#223d65','#edf1f8'],
  ['pro-clinic','Pro · Клиника',true,'#175d51','#e8f4f1'],
  ['pro-luxe','Pro · Элегантный',true,'#705c43','#f7f2ea'],
  ['pro-contrast','Pro · Контраст',true,'#133c2d','#e7f3ec']
].map(([id,name,pro,primary,soft]) => ({id,name,pro,primary,soft}));

async function ensureStore() {
  await fs.mkdir(dataRoot(), { recursive: true });
  await fs.mkdir(mediaRoot(), { recursive: true });
  try { await fs.access(dbFile()); }
  catch {
    await fs.writeFile(dbFile(), JSON.stringify({
      schemaVersion: 1,
      hospitals: [],
      activity: [{ id: crypto.randomUUID(), at: new Date().toISOString(), text: 'Рабочее пространство создано' }],
      settings: { serverUrl: '' }
    }, null, 2));
  }
}
async function loadStore() {
  await ensureStore();
  try {
    const data = JSON.parse(await fs.readFile(dbFile(), 'utf8'));
    if (!Array.isArray(data.hospitals) || !Array.isArray(data.activity)) throw new Error('Invalid store');
    return data;
  } catch {
    throw new Error('Не удалось прочитать локальную базу. Сделай резервную копию папки данных перед восстановлением.');
  }
}
async function saveStore(data) {
  const temp = dbFile() + '.tmp';
  await fs.writeFile(temp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(temp, dbFile());
}
function cleanText(value, max = 500) {
  return String(value || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, max);
}
function makeSlug(value) {
  const map = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };
  return cleanText(value, 120).toLowerCase().split('').map(ch => map[ch] ?? ch)
    .join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 56);
}
function addActivity(store, text) {
  store.activity.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), text: cleanText(text, 220) });
  store.activity = store.activity.slice(0, 100);
}
function validAsset(dataUrl) {
  return typeof dataUrl === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl) && dataUrl.length < 3_000_000;
}
function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1120, minHeight: 720,
    backgroundColor: '#f4f8f6',
    title: 'PAI-DOMEN — Больницы',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.handle('workspace:get', async () => ({ ...(await loadStore()), templates }));
ipcMain.handle('hospital:save', async (_event, input) => {
  const store = await loadStore();
  const id = cleanText(input?.id, 80) || crypto.randomUUID();
  const existing = store.hospitals.find(h => h.id === id);
  const name = cleanText(input?.name, 160);
  if (!name) throw new Error('Укажи название больницы.');
  const slug = makeSlug(input?.slug || name);
  if (!slug) throw new Error('Не удалось создать адрес сайта — проверь название.');
  if (store.hospitals.some(h => h.slug === slug && h.id !== id)) throw new Error('Такой адрес уже занят в локальном списке.');
  const template = templates.find(t => t.id === input?.templateId) || templates[0];
  const proEnabled = input?.proEnabled === true;
  if (template.pro && !proEnabled) throw new Error('Pro-тема доступна после выдачи Pro-доступа администратором.');
  const hospital = {
    ...(existing || {}),
    id, name, slug,
    city: cleanText(input?.city, 100),
    phone: cleanText(input?.phone, 50),
    email: cleanText(input?.email, 160),
    address: cleanText(input?.address, 220),
    description: cleanText(input?.description, 1200),
    templateId: template.id,
    proEnabled,
    status: cleanText(input?.status || existing?.status || 'Черновик', 40),
    departments: {
      information: cleanText(input?.information, 1000),
      therapy: cleanText(input?.therapy, 1000),
      infection: cleanText(input?.infection, 1000)
    },
    assets: existing?.assets || {},
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (!existing) store.hospitals.unshift(hospital);
  else store.hospitals = store.hospitals.map(h => h.id === id ? hospital : h);
  addActivity(store, (existing ? 'Обновлена больница: ' : 'Добавлена больница: ') + name);
  await saveStore(store);
  return hospital;
});
ipcMain.handle('hospital:delete', async (_event, id) => {
  const store = await loadStore();
  const hospital = store.hospitals.find(h => h.id === id);
  if (!hospital) return false;
  store.hospitals = store.hospitals.filter(h => h.id !== id);
  await fs.rm(path.join(mediaRoot(), id), { recursive: true, force: true });
  addActivity(store, 'Удалена запись больницы: ' + hospital.name);
  await saveStore(store);
  return true;
});
ipcMain.handle('hospital:asset', async (_event, { hospitalId, kind, dataUrl }) => {
  if (!['logo','seal','signature'].includes(kind) || !validAsset(dataUrl)) throw new Error('Неверный тип файла. Используй PNG до 2 МБ после обрезки.');
  const store = await loadStore();
  const hospital = store.hospitals.find(h => h.id === hospitalId);
  if (!hospital) throw new Error('Больница не найдена.');
  hospital.assets = hospital.assets || {};
  hospital.assets[kind] = dataUrl;
  hospital.updatedAt = new Date().toISOString();
  addActivity(store, 'Обновлено изображение (' + kind + '): ' + hospital.name);
  await saveStore(store);
  return hospital;
});
ipcMain.handle('hospital:asset:remove', async (_event, { hospitalId, kind }) => {
  const store = await loadStore();
  const hospital = store.hospitals.find(h => h.id === hospitalId);
  if (!hospital || !['logo','seal','signature'].includes(kind)) return false;
  if (hospital.assets) delete hospital.assets[kind];
  addActivity(store, 'Удалено изображение (' + kind + '): ' + hospital.name);
  await saveStore(store);
  return true;
});
ipcMain.handle('library:import', async (_event, hospitalId) => {
  const store = await loadStore();
  if (!store.hospitals.some(h => h.id === hospitalId)) throw new Error('Сначала выбери больницу.');
  const choice = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile','multiSelections'],
    filters: [{ name: 'Документы и изображения', extensions: ['pdf','png','jpg','jpeg','doc','docx','xls','xlsx','txt'] }]
  });
  if (choice.canceled) return [];
  const folder = path.join(mediaRoot(), hospitalId);
  await fs.mkdir(folder, { recursive: true });
  const result = [];
  for (const source of choice.filePaths.slice(0, 30)) {
    const stat = await fs.stat(source);
    if (stat.size > 25 * 1024 * 1024) continue;
    const ext = path.extname(source).toLowerCase();
    const id = crypto.randomUUID();
    const name = path.basename(source).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120);
    const target = path.join(folder, id + ext);
    await fs.copyFile(source, target);
    result.push({ id, name, size: stat.size, path: target, addedAt: new Date().toISOString() });
  }
  const hospital = store.hospitals.find(h => h.id === hospitalId);
  hospital.files = [...(hospital.files || []), ...result];
  addActivity(store, 'Добавлено файлов: ' + result.length + ' — ' + hospital.name);
  await saveStore(store);
  return result.map(({path: filePath, ...file}) => file);
});
ipcMain.handle('library:open', async (_event, { hospitalId, fileId }) => {
  const store = await loadStore();
  const hospital = store.hospitals.find(h => h.id === hospitalId);
  const file = hospital?.files?.find(f => f.id === fileId);
  if (!file || !file.path.startsWith(path.join(mediaRoot(), hospitalId))) throw new Error('Файл не найден.');
  const { shell } = require('electron');
  const err = await shell.openPath(file.path);
  if (err) throw new Error(err);
  return true;
});
ipcMain.handle('library:remove', async (_event, { hospitalId, fileId }) => {
  const store = await loadStore();
  const hospital = store.hospitals.find(h => h.id === hospitalId);
  const file = hospital?.files?.find(f => f.id === fileId);
  if (!file) return false;
  try { await fs.unlink(file.path); } catch {}
  hospital.files = hospital.files.filter(f => f.id !== fileId);
  addActivity(store, 'Удалён файл: ' + file.name);
  await saveStore(store);
  return true;
});
ipcMain.handle('settings:save', async (_event, input) => {
  const store = await loadStore();
  const serverUrl = cleanText(input?.serverUrl, 300);
  if (serverUrl && !/^https:\/\//i.test(serverUrl)) throw new Error('Адрес сервера должен начинаться с https://');
  store.settings = { ...(store.settings || {}), serverUrl };
  addActivity(store, 'Изменены настройки подключения');
  await saveStore(store);
  return store.settings;
});
ipcMain.handle('site:export', async (_event, hospitalId) => {
  const store = await loadStore();
  const hospital = store.hospitals.find(h => h.id === hospitalId);
  if (!hospital) throw new Error('Сначала выбери больницу.');
  const choice = await dialog.showSaveDialog(mainWindow, {
    title: 'Экспорт сайта больницы',
    defaultPath: hospital.slug + '-site.zip',
    filters: [{ name: 'ZIP-архив', extensions: ['zip'] }]
  });
  if (choice.canceled || !choice.filePath) return null;
  const theme = templates.find(t => t.id === hospital.templateId) || templates[0];
  const e = escapeHtml;
  const content = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(hospital.name)}</title><style>:root{--accent:${theme.primary};--soft:${theme.soft}}*{box-sizing:border-box}body{margin:0;background:#f4f8f6;color:#18342a;font:16px/1.6 Inter,Arial,sans-serif}.top{background:white;border-bottom:1px solid #e4eee8;padding:22px max(5vw,24px);display:flex;gap:18px;align-items:center}.logo{width:62px;height:62px;object-fit:contain;border-radius:16px}.wrap{max-width:1080px;margin:42px auto;padding:0 24px}.hero{background:linear-gradient(120deg,var(--soft),white);border-radius:24px;padding:48px}.tag{color:var(--accent);font-weight:700}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;margin-top:24px}.card{background:white;border:1px solid #e5eee8;border-radius:18px;padding:24px}.btn{display:inline-block;background:var(--accent);color:white;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:700}.muted{color:#60766b}footer{margin-top:42px;padding:28px;text-align:center;color:#71867c}@media(max-width:600px){.hero{padding:28px}}</style></head><body><header class="top">${hospital.assets?.logo ? '<img class="logo" src="data:image/png;base64,'+hospital.assets.logo.split(',')[1]+'">' : ''}<div><strong>PAI-DOMEN</strong><div class="muted">Медицинская организация</div></div></header><main class="wrap"><section class="hero"><span class="tag">ОФИЦИАЛЬНЫЙ САЙТ</span><h1>${e(hospital.name)}</h1><p>${e(hospital.description)}</p><a class="btn" href="tel:${e(hospital.phone)}">Связаться с больницей</a></section><section class="grid"><article class="card"><h2>Информация</h2><p>${e(hospital.departments?.information || hospital.address)}</p></article><article class="card"><h2>Терапевтическое отделение</h2><p>${e(hospital.departments?.therapy || 'Информация уточняется')}</p></article><article class="card"><h2>Инфекционное отделение</h2><p>${e(hospital.departments?.infection || 'Информация уточняется')}</p></article></section><section class="card" style="margin-top:18px"><h2>Контакты</h2><p>${e(hospital.address)}</p><p>${e(hospital.phone)} · ${e(hospital.email)}</p></section></main><footer>Сайт подготовлен в PAI-DOMEN · Для публикации подключите домен и серверную часть</footer></body></html>`;
  const out = fs.createWriteStream(choice.filePath);
  const zip = archiver('zip', { zlib: { level: 8 } });
  const done = new Promise((resolve, reject) => {
    out.on('close', resolve); zip.on('error', reject);
  });
  zip.pipe(out);
  zip.append(content, { name: 'index.html' });
  zip.append('Экспортированный статический шаблон сайта. Формы отправки и серверные функции требуют подключения к серверу PAI-DOMEN.', { name: 'README.txt' });
  await zip.finalize();
  await done;
  addActivity(store, 'Экспортирован сайт: ' + hospital.name);
  await saveStore(store);
  return choice.filePath;
});

app.whenReady().then(async () => { await ensureStore(); createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
