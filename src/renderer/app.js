let workspace = { hospitals: [], activity: [], settings: {}, templates: [] };
let currentView = 'dashboard';
let editingHospitalId = null;
let assetHospitalId = null;
let builderHospitalId = '';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const byId = id => workspace.hospitals.find(h => h.id === id);
const template = id => workspace.templates.find(t => t.id === id) || workspace.templates[0];

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3200);
}
function formatDate(value) {
  try { return new Date(value).toLocaleString('ru-RU', { dateStyle:'short', timeStyle:'short' }); }
  catch { return ''; }
}
function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' Б';
  if (bytes < 1024*1024) return (bytes/1024).toFixed(0) + ' КБ';
  return (bytes/1024/1024).toFixed(1) + ' МБ';
}
function initials(name) {
  return String(name || 'Б').trim().split(/\s+/).slice(0,2).map(s => s[0] || '').join('').toUpperCase();
}
function navigate(view) {
  currentView = view;
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + view));
  document.querySelectorAll('.nav-item[data-view]').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  const titles = { dashboard:'Обзор', hospitals:'Больницы', builder:'Конструктор сайтов', library:'Файлы и документы', activity:'История действий', settings:'Настройки' };
  $('page-title').textContent = titles[view] || 'Рабочее пространство';
  if (view === 'builder') renderBuilder();
  if (view === 'library') renderLibrary();
  if (view === 'activity') renderActivity();
}
function updateSelects() {
  const options = workspace.hospitals.map(h => '<option value="' + esc(h.id) + '">' + esc(h.name) + '</option>').join('');
  const b = $('builder-hospital');
  const l = $('library-hospital');
  const oldB = builderHospitalId || b.value;
  const oldL = l.value;
  b.innerHTML = '<option value="">Не выбрана</option>' + options;
  l.innerHTML = '<option value="">Выбери больницу</option>' + options;
  if (workspace.hospitals.some(h => h.id === oldB)) b.value = oldB;
  if (workspace.hospitals.some(h => h.id === oldL)) l.value = oldL;
  if (!builderHospitalId && workspace.hospitals.length) builderHospitalId = workspace.hospitals[0].id;
  if (workspace.hospitals.some(h => h.id === builderHospitalId)) b.value = builderHospitalId;
  $('import-files').disabled = !l.value;
}
function renderDashboard() {
  const totalFiles = workspace.hospitals.reduce((n,h) => n + (h.files || []).length, 0);
  $('stat-hospitals').textContent = workspace.hospitals.length;
  $('stat-sites').textContent = workspace.hospitals.filter(h => h.name && h.slug).length;
  $('stat-files').textContent = totalFiles;
  if (!workspace.hospitals.length) {
    $('dashboard-hospitals').className = 'empty-state';
    $('dashboard-hospitals').textContent = 'Пока нет больниц. Добавь первую организацию, чтобы начать настройку сайта.';
  } else {
    $('dashboard-hospitals').className = 'hospital-grid';
    $('dashboard-hospitals').innerHTML = workspace.hospitals.slice(0,4).map(h => {
      const t = template(h.templateId);
      return '<article class="hospital-card"><div class="hospital-card-top"><div class="hospital-avatar">' + (h.assets?.logo ? '<img src="' + h.assets.logo + '">' : esc(initials(h.name))) + '</div><div><h3>' + esc(h.name) + '</h3><div class="muted">' + esc(h.city || 'Город не указан') + '</div></div></div><div class="hospital-meta"><span class="chip">' + esc(h.status || 'Черновик') + '</span><span class="chip">' + esc(t.name) + '</span></div><div class="card-actions"><button class="small-btn" data-edit="' + esc(h.id) + '">Открыть карточку</button><button class="small-btn" data-assets="' + esc(h.id) + '">Печать и подпись</button></div></article>';
    }).join('');
  }
}
function renderHospitals(filter = $('hospital-search').value) {
  const term = String(filter || '').trim().toLowerCase();
  const list = workspace.hospitals.filter(h => [h.name,h.city,h.slug,h.address].join(' ').toLowerCase().includes(term));
  const target = $('hospital-list');
  if (!list.length) {
    target.innerHTML = '<div class="empty-state" style="grid-column:1/-1">' + (term ? 'По запросу ничего не найдено.' : 'Список пока пуст. Добавь больницу и начни создавать её сайт.') + '</div>';
    return;
  }
  target.innerHTML = list.map(h => {
    const t = template(h.templateId);
    return '<article class="hospital-card"><div class="hospital-card-top"><div class="hospital-avatar">' + (h.assets?.logo ? '<img src="' + h.assets.logo + '">' : esc(initials(h.name))) + '</div><div><h3>' + esc(h.name) + '</h3><div class="muted">' + esc(h.city || 'Город не указан') + ' · /hospitals/' + esc(h.slug) + '/</div></div></div><div class="hospital-meta"><span class="chip">' + esc(h.status || 'Черновик') + '</span><span class="chip">' + esc(t.name) + '</span>' + (h.proEnabled ? '<span class="chip pro">PRO</span>' : '') + '</div><div class="muted" style="margin-bottom:13px">' + esc(h.phone || 'Телефон не указан') + (h.email ? ' · ' + esc(h.email) : '') + '</div><div class="card-actions"><button class="small-btn" data-edit="' + esc(h.id) + '">Изменить</button><button class="small-btn" data-builder="' + esc(h.id) + '">Сайт</button><button class="small-btn" data-assets="' + esc(h.id) + '">Материалы</button><button class="small-btn" data-delete="' + esc(h.id) + '">Удалить</button></div></article>';
  }).join('');
}
function renderTemplateSelect(selected, proEnabled) {
  $('hospital-template').innerHTML = workspace.templates.map(t => '<option value="' + esc(t.id) + '"' + (t.id === selected ? ' selected' : '') + (t.pro && !proEnabled ? ' disabled' : '') + '>' + esc(t.name) + (t.pro ? ' · Pro' : '') + (t.pro && !proEnabled ? ' (закрыта)' : '') + '</option>').join('');
}
function openEditor(id = null) {
  editingHospitalId = id;
  const h = id ? byId(id) : null;
  $('modal-title').textContent = h ? 'Карточка больницы' : 'Новая больница';
  $('hospital-id').value = h?.id || '';
  $('hospital-name').value = h?.name || '';
  $('hospital-city').value = h?.city || '';
  $('hospital-slug').value = h?.slug || '';
  $('hospital-phone').value = h?.phone || '';
  $('hospital-email').value = h?.email || '';
  $('hospital-address').value = h?.address || '';
  $('hospital-description').value = h?.description || '';
  $('hospital-information').value = h?.departments?.information || '';
  $('hospital-therapy').value = h?.departments?.therapy || '';
  $('hospital-infection').value = h?.departments?.infection || '';
  $('hospital-status').value = h?.status || 'Черновик';
  $('hospital-pro').checked = h?.proEnabled === true;
  renderTemplateSelect(h?.templateId || 'classic-green', h?.proEnabled === true);
  $('hospital-dialog').showModal();
}
function closeEditor() { $('hospital-dialog').close(); }
async function saveEditor(event) {
  event.preventDefault();
  const input = {
    id: $('hospital-id').value || undefined,
    name: $('hospital-name').value,
    city: $('hospital-city').value,
    slug: $('hospital-slug').value,
    phone: $('hospital-phone').value,
    email: $('hospital-email').value,
    address: $('hospital-address').value,
    description: $('hospital-description').value,
    information: $('hospital-information').value,
    therapy: $('hospital-therapy').value,
    infection: $('hospital-infection').value,
    templateId: $('hospital-template').value,
    status: $('hospital-status').value,
    proEnabled: $('hospital-pro').checked
  };
  try {
    const saved = await window.pai.saveHospital(input);
    builderHospitalId = saved.id;
    closeEditor();
    await reload();
    toast('Карточка больницы сохранена.');
  } catch (error) { toast(error.message || 'Не удалось сохранить больницу.'); }
}
function renderBuilder() {
  const id = $('builder-hospital').value || builderHospitalId;
  const h = byId(id);
  builderHospitalId = h?.id || '';
  if (!h) {
    $('builder-info').textContent = 'Создай больницу в разделе «Больницы», чтобы настроить её сайт.';
    $('template-grid').innerHTML = '';
    $('site-preview').innerHTML = '<div class="preview-placeholder">Выбери больницу, чтобы увидеть предпросмотр её сайта.</div>';
    $('export-site').disabled = true;
    return;
  }
  $('builder-info').innerHTML = '<b>' + esc(h.name) + '</b><br>Адрес: pai-domen.ru/hospitals/' + esc(h.slug) + '/';
  $('template-grid').innerHTML = workspace.templates.map(t => {
    const locked = t.pro && !h.proEnabled;
    return '<button class="template-card ' + (t.id === h.templateId ? 'selected ' : '') + (locked ? 'locked' : '') + '" data-template="' + esc(t.id) + '" ' + (locked ? 'disabled title="Сначала выдай этой больнице Pro-доступ"' : '') + '><div class="template-swatch" style="background:linear-gradient(110deg,' + esc(t.primary) + ',' + esc(t.soft) + ')"></div><b>' + esc(t.name) + '</b><small>' + (t.pro ? (locked ? '🔒 Pro закрыт' : 'PRO доступен') : 'Базовая тема') + '</small></button>';
  }).join('');
  const t = template(h.templateId);
  const logo = h.assets?.logo ? '<img class="preview-logo" src="' + h.assets.logo + '">' : '<div class="preview-logo" style="display:grid;place-items:center;color:' + esc(t.primary) + ';font-weight:800">P</div>';
  $('site-preview').innerHTML = '<div style="--preview-accent:' + esc(t.primary) + ';--preview-soft:' + esc(t.soft) + '">' +
    '<div class="preview-top">' + logo + '<div><b>' + esc(h.name) + '</b><small>Медицинская организация · PAI-DOMEN</small></div></div>' +
    '<div class="preview-hero"><span>ОФИЦИАЛЬНЫЙ САЙТ БОЛЬНИЦЫ</span><h2>' + esc(h.name) + '</h2><p>' + esc(h.description || 'Информация о медицинской организации и доступных отделениях.') + '</p><span class="preview-btn">Контактная информация</span></div>' +
    '<div class="preview-departments"><article><b>Информационный блок</b><p>' + esc(h.departments?.information || h.address || 'Информация уточняется') + '</p></article><article><b>Терапевтическое отделение</b><p>' + esc(h.departments?.therapy || 'Информация уточняется') + '</p></article><article><b>Инфекционное отделение</b><p>' + esc(h.departments?.infection || 'Информация уточняется') + '</p></article><article><b>Контакты</b><p>' + esc(h.phone || 'Телефон не указан') + '<br>' + esc(h.email || '') + '</p></article></div></div>';
  $('export-site').disabled = false;
}
async function setTemplate(id) {
  const h = byId(builderHospitalId);
  const t = template(id);
  if (!h || !t) return;
  if (t.pro && !h.proEnabled) { toast('Эта тема доступна после выдачи Pro-доступа.'); return; }
  try {
    await window.pai.saveHospital({
      id:h.id, name:h.name, city:h.city, slug:h.slug, phone:h.phone, email:h.email,
      address:h.address, description:h.description,
      information:h.departments?.information || '',
      therapy:h.departments?.therapy || '',
      infection:h.departments?.infection || '',
      templateId:id, status:h.status, proEnabled:h.proEnabled === true
    });
    await reload();
    $('builder-hospital').value = h.id;
    renderBuilder();
    toast('Тема оформления изменена.');
  } catch (error) { toast(error.message || 'Не удалось изменить тему.'); }
}
async function openAssets(id) {
  const h = byId(id);
  if (!h) return;
  assetHospitalId = id;
  $('assets-hospital-name').textContent = h.name;
  for (const kind of ['logo','seal','signature']) {
    const box = $('preview-' + kind);
    box.innerHTML = h.assets?.[kind] ? '<img src="' + h.assets[kind] + '">' : ({logo:'LOGO',seal:'ПЕЧАТЬ',signature:'ПОДПИСЬ'}[kind]);
  }
  $('assets-dialog').showModal();
}
async function cropAndSave(file, kind) {
  if (!assetHospitalId || !file) return;
  if (!['image/png','image/jpeg'].includes(file.type)) { toast('Выбери PNG или JPEG.'); return; }
  if (file.size > 12 * 1024 * 1024) { toast('Исходное изображение больше 12 МБ.'); return; }
  try {
    const image = await createImageBitmap(file);
    const side = Math.min(image.width, image.height);
    const sx = Math.floor((image.width-side)/2);
    const sy = Math.floor((image.height-side)/2);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const context = canvas.getContext('2d');
    context.drawImage(image, sx, sy, side, side, 0, 0, 512, 512);
    const dataUrl = canvas.toDataURL('image/png');
    await window.pai.saveAsset({ hospitalId:assetHospitalId, kind, dataUrl });
    await reload();
    const h = byId(assetHospitalId);
    $('preview-' + kind).innerHTML = '<img src="' + h.assets[kind] + '">';
    toast('Изображение сохранено и обрезано до 512 × 512.');
  } catch (error) { toast(error.message || 'Не удалось сохранить изображение.'); }
}
function renderLibrary() {
  const id = $('library-hospital').value;
  $('import-files').disabled = !id;
  if (!id) { $('file-list').className = 'file-list empty-state'; $('file-list').textContent = 'Выбери больницу, чтобы открыть её библиотеку файлов.'; return; }
  const h = byId(id);
  const files = h?.files || [];
  const target = $('file-list');
  if (!files.length) { target.className = 'file-list empty-state'; target.textContent = 'В библиотеке этой больницы пока нет файлов.'; return; }
  target.className = 'file-list';
  target.innerHTML = files.map(f => '<div class="file-row"><div><b>' + esc(f.name) + '</b><small>' + formatBytes(f.size) + ' · ' + formatDate(f.addedAt) + '</small></div><div class="card-actions"><button class="small-btn" data-open-file="' + esc(f.id) + '">Открыть</button><button class="small-btn" data-remove-file="' + esc(f.id) + '">Удалить</button></div></div>').join('');
}
function renderActivity() {
  $('activity-list').innerHTML = workspace.activity.length ? workspace.activity.map(item => '<div class="activity-item"><div class="activity-mark">✓</div><div><b>' + esc(item.text) + '</b><small>' + formatDate(item.at) + '</small></div></div>').join('') : '<div class="empty-state">Пока нет действий.</div>';
}
async function reload() {
  workspace = await window.pai.getWorkspace();
  updateSelects();
  renderDashboard();
  renderHospitals();
  if (currentView === 'builder') renderBuilder();
  if (currentView === 'library') renderLibrary();
  if (currentView === 'activity') renderActivity();
  if ($('server-url')) $('server-url').value = workspace.settings?.serverUrl || '';
}

document.querySelectorAll('.nav-item[data-view]').forEach(el => el.addEventListener('click', () => navigate(el.dataset.view)));
document.querySelectorAll('[data-goto]').forEach(el => el.addEventListener('click', () => navigate(el.dataset.goto)));
document.querySelectorAll('[data-action="new"]').forEach(el => el.addEventListener('click', () => openEditor()));
$('new-hospital').addEventListener('click', () => openEditor());
$('new-hospital-2').addEventListener('click', () => openEditor());
$('hospital-form').addEventListener('submit', saveEditor);
$('hospital-pro').addEventListener('change', () => {
  const selected = $('hospital-template').value;
  const selectedTemplate = template(selected);
  renderTemplateSelect(selectedTemplate?.pro && !$('hospital-pro').checked ? 'classic-green' : selected, $('hospital-pro').checked);
});
$('close-modal').addEventListener('click', closeEditor);
$('cancel-modal').addEventListener('click', closeEditor);
$('hospital-search').addEventListener('input', e => renderHospitals(e.target.value));
$('hospital-list').addEventListener('click', async e => {
  const edit = e.target.closest('[data-edit]')?.dataset.edit;
  const assets = e.target.closest('[data-assets]')?.dataset.assets;
  const builder = e.target.closest('[data-builder]')?.dataset.builder;
  const del = e.target.closest('[data-delete]')?.dataset.delete;
  if (edit) openEditor(edit);
  if (assets) openAssets(assets);
  if (builder) { builderHospitalId = builder; $('builder-hospital').value = builder; navigate('builder'); }
  if (del) {
    const h = byId(del);
    if (h && confirm('Удалить запись «' + h.name + '» из локального списка?')) {
      await window.pai.deleteHospital(del); await reload(); toast('Запись удалена.');
    }
  }
});
$('dashboard-hospitals').addEventListener('click', e => {
  const edit = e.target.closest('[data-edit]')?.dataset.edit;
  const assets = e.target.closest('[data-assets]')?.dataset.assets;
  if (edit) openEditor(edit);
  if (assets) openAssets(assets);
});
$('builder-hospital').addEventListener('change', e => { builderHospitalId = e.target.value; renderBuilder(); });
$('template-grid').addEventListener('click', e => {
  const id = e.target.closest('[data-template]')?.dataset.template;
  if (id) setTemplate(id);
});
$('export-site').addEventListener('click', async () => {
  if (!builderHospitalId) return;
  try {
    const result = await window.pai.exportSite(builderHospitalId);
    if (result) { await reload(); toast('ZIP сайта экспортирован: ' + result); }
  } catch (error) { toast(error.message || 'Ошибка экспорта.'); }
});
$('library-hospital').addEventListener('change', renderLibrary);
$('import-files').addEventListener('click', async () => {
  const id = $('library-hospital').value;
  if (!id) return;
  try { const files = await window.pai.importFiles(id); await reload(); renderLibrary(); toast('Добавлено файлов: ' + files.length); }
  catch (error) { toast(error.message || 'Ошибка импорта файлов.'); }
});
$('file-list').addEventListener('click', async e => {
  const open = e.target.closest('[data-open-file]')?.dataset.openFile;
  const remove = e.target.closest('[data-remove-file]')?.dataset.removeFile;
  const id = $('library-hospital').value;
  try {
    if (open) await window.pai.openFile({ hospitalId:id, fileId:open });
    if (remove && confirm('Удалить этот файл из библиотеки?')) { await window.pai.removeFile({ hospitalId:id, fileId:remove }); await reload(); renderLibrary(); toast('Файл удалён.'); }
  } catch (error) { toast(error.message || 'Операция с файлом не выполнена.'); }
});
$('close-assets').addEventListener('click', () => $('assets-dialog').close());
$('close-assets-bottom').addEventListener('click', () => $('assets-dialog').close());
$('assets-dialog').addEventListener('change', async e => {
  const kind = e.target.dataset.asset;
  const file = e.target.files?.[0];
  if (kind && file) { await cropAndSave(file, kind); e.target.value = ''; }
});
$('save-settings').addEventListener('click', async () => {
  try { await window.pai.saveSettings({ serverUrl:$('server-url').value }); await reload(); toast('Настройки сохранены. Серверная синхронизация пока не активна.'); }
  catch (error) { toast(error.message || 'Не удалось сохранить настройки.'); }
});

reload().catch(error => toast(error.message || 'Не удалось открыть рабочее пространство.'));
