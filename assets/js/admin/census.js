// Douar census (private). The database (20_census.sql) enforces who can read or write;
// this tab is only the screen. Nothing is stored on the device except the last map position.
import { sb } from '../supabase.js';
import { $, esc, toast, busy, loadScript, fmtDate, normalizePhone } from '../ui.js';
import { modal } from './modal.js';
import { icon, badge, pageHeader, emptyState, loadingState, errorState } from './ds.js';
import { sectorAt, byPath, drawSectors, manageSectors, colorOf } from './sectors.js';

const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const DEFAULT_VIEW = { c: [31.543, -8.764], z: 12 }; // Chichaoua; the map moves to the pins once there are some
const INCOME = { none: 'بدون دخل', low: 'ضعيف', medium: 'متوسط', good: 'جيد' };
const NEEDS = ['مواد غذائية', 'أدوية', 'تطبيب', 'دعم مدرسي', 'إصلاح السكن', 'ماء / كهرباء', 'ملابس وأغطية', 'كرسي أو معدات طبية', 'وثائق إدارية', 'شغل'];
const RELATIONS = ['رب الأسرة', 'الزوج(ة)', 'ابن(ة)', 'أب / أم', 'أخ / أخت', 'حفيد(ة)', 'آخر'];
const SCHOOLING = ['أقل من سن التمدرس', 'يدرس', 'انقطع عن الدراسة', 'لم يدرس', 'أنهى الدراسة'];
const GRADES = ['التعليم الأولي', 'الابتدائي', 'الأولى إعدادي', 'الثانية إعدادي', 'الثالثة إعدادي', 'الجذع المشترك', 'الأولى باكالوريا', 'الثانية باكالوريا', 'التعليم العالي'];
// share of the factual fields that are filled in
const progress = (h) => {
  const v = [h.phone, h.area, h.lat, h.income, ...h.census_people.flatMap((p) => [p.full_name, p.sex, p.birth_year, p.relation, p.schooling, ...(p.schooling === 'يدرس' ? [p.grade,] : [])])];
  return Math.round(100 * v.filter((x) => x != null && x !== '').length / v.length);
};
const FILTERS = {
  all: ['كل الأسر', () => true],
  chronic: ['مرض مزمن', (h) => h.census_people.some((p) => p.chronic)],
  medicine: ['يحتاج أدوية', (h) => h.census_people.some((p) => p.needs_medicine)],
  disability: ['إعاقة', (h) => h.census_people.some((p) => p.disability)],
  orphan: ['أيتام', (h) => h.census_people.some((p) => p.orphan)],
  widow: ['أرامل', (h) => h.census_people.some((p) => p.widow)],
  poor: ['دخل ضعيف', (h) => h.income === 'none' || h.income === 'low'],
  needs: ['لديها حاجيات', (h) => h.needs.length > 0],
};
const options = (list, sel, empty = '—') => `<option value="">${empty}</option>` + list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
const same = (list) => list.map((x) => [x, x]);

async function loadLeaflet() {
  if (!document.querySelector('link[data-leaflet]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LEAFLET + 'leaflet.min.css'; l.dataset.leaflet = '1'; document.head.append(l);
  }
  await loadScript(LEAFLET + 'leaflet.min.js');
  return window.L;
}
function baseMap(L, node, view) {
  const map = L.map(node).setView(view.c, view.z);
  const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 18, attribution: 'Imagery © Esri' }).addTo(map);
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap' });
  L.control.layers({ 'صور جوية': satellite, 'خريطة': streets }).addTo(map);
  return map;
}
const myPosition = () => new Promise((res, rej) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition((p) => res([p.coords.latitude, p.coords.longitude]), () => rej(new Error('تعذر تحديد موقعك. فعّل الموقع في المتصفح')), { enableHighAccuracy: true, timeout: 15000 })
  : rej(new Error('المتصفح لا يدعم تحديد الموقع')));

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="cHead"></div>
    <div id="cStats" class="grid grid-cols-3 md:grid-cols-3 xl:grid-cols-6 gap-2.5"></div>
    <div class="card !p-3.5 flex flex-wrap gap-2 items-center">
      <input id="cSearch" class="inp !w-auto flex-1 min-w-[180px]" placeholder="ابحث باسم العائلة أو الفرد أو الحي">
      <select id="cFilter" class="inp !w-auto">${Object.entries(FILTERS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <button id="cSectors" class="btn bg-slate-100 hidden">الأحياء</button>
      <button id="cAdd" class="btn btn-add">${icon('plus', 'w-4 h-4')}<span>أسرة جديدة</span></button>
    </div>
    <div class="card !p-2 flex flex-col items-center gap-1.5 map-touch">
      <div id="cMap" dir="ltr" class="w-full h-[60vh] rounded-xl relative z-0" style="isolation:isolate"></div>
      <small class="hidden [@media(pointer:coarse)]:block text-slate-500 mb-2">اضغط مطولاً على أي نقطة لإضافة أسرة</small>
    </div>
    <div id="cList" class="space-y-2.5">${loadingState('جارٍ تحميل المعطيات...')}</div>
  </div>`;
  const q = (s) => el.querySelector(s);
  let rows = [], map, pins, L, fitted = false;
  let sectors = [], ready = false, outlines; // ready: the sectors table exists (22_census_sectors.sql)
  const openFolders = new Set();

  const shown = () => {
    const term = q('#cSearch').value.trim().toLowerCase(), test = FILTERS[q('#cFilter').value][1];
    return rows.filter((h) => test(h) && (!term || [h.family_name, h.head_name, h.area, ...h.census_people.map((p) => p.full_name)].join(' ').toLowerCase().includes(term)));
  };

  // one folder per sector; folders and the homes inside them follow their position on the map
  function folderList(list) {
    const group = new Map();
    list.forEach((h) => { const name = h.area?.trim() || ''; (group.get(name) || group.set(name, []).get(name)).push(h); });
    const byName = (a, b) => a.family_name.localeCompare(b.family_name, 'ar');
    const folders = [...group].map(([name, homes]) => {
      // numbers come from the whole sector, so they do not change while searching or filtering
      const all = rows.filter((h) => (h.area?.trim() || '') === name);
      const path = byPath(all.filter((h) => h.lat != null), (h) => [h.lat, h.lng]);
      const order = new Map(path.map((h, i) => [h.id, i + 1]));
      homes.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity) || byName(a, b));
      const i = sectors.findIndex((s) => s.name === name);
      const mid = path.length ? [0, 1].map((k) => path.reduce((s, h) => s + [h.lat, h.lng][k], 0) / path.length) : null;
      return { name, homes, order, mid, color: i < 0 ? '#94a3b8' : colorOf(i) };
    });
    const named = folders.filter((g) => g.name);
    return [...byPath(named.filter((g) => g.mid), (g) => g.mid), ...named.filter((g) => !g.mid).sort((a, b) => a.name.localeCompare(b.name, 'ar')), ...folders.filter((g) => !g.name)];
  }

  function draw() {
    const list = shown(), people = rows.flatMap((h) => h.census_people);
    q('#cHead').innerHTML = pageHeader({ iconName: 'home', title: 'سجل الساكنة', subtitle: 'معطيات سرية: لا تشاركها ولا تصورها'});
    q('#cStats').innerHTML = [['الأسر', rows.length], ['السكان', people.length], ['التلاميذ', people.filter((p) => p.schooling === 'يدرس').length],
      ['مرض مزمن', people.filter((p) => p.chronic).length], ['إعاقة', people.filter((p) => p.disability).length], ['دخل ضعيف', rows.filter(FILTERS.poor[1]).length]]
      .map(([l, n]) => `<div class="card !p-3 text-center"><p class="text-2xl font-black text-tyadDark">${n}</p><p class="text-[11px] font-bold text-slate-500">${l}</p></div>`).join('');
    const card = (h, n) => `<button type="button" data-id="${h.id}" class="ds-record-card text-right">
        <p class="font-black text-tyadDark text-sm">${n ? `<span class="text-slate-400">${n}.</span> ` : ''}${esc(h.family_name)} <span class="text-slate-400 font-bold">(${h.census_people.length})</span></p>
        <p class="text-[11px] text-slate-500 font-semibold">${esc(h.head_name || '—')}${h.lat == null ? ' • بدون موقع' : ''}</p>
        <div class="flex items-center gap-2 mt-2"><progress class="flex-1 h-1.5" max="100" value="${progress(h)}" style="accent-color:#1D63B8" aria-label="نسبة المعطيات المملوءة"></progress><span class="text-[11px] font-bold text-slate-500">${progress(h)}%</span></div>
      </button>`;
    const searching = q('#cSearch').value.trim() !== '';
    q('#cList').innerHTML = folderList(list).map((g) => `<details data-folder="${esc(g.name)}" class="card !p-0 overflow-hidden" ${searching || openFolders.has(g.name) ? 'open' : ''}>
        <summary class="cursor-pointer select-none flex items-center gap-2 p-3.5">
          <span class="w-3 h-3 rounded-full shrink-0" style="background:${g.color}"></span>
          <span class="flex-1 font-black text-tyadDark text-sm">${esc(g.name || 'بدون حي')}</span>
          <span class="text-[11px] font-bold text-slate-500">${g.homes.length} أسرة • ${g.homes.reduce((n, h) => n + h.census_people.length, 0)} فرد</span></summary>
        <div class="grid grid-cols-2 xl:grid-cols-3 gap-2.5 p-2.5 pt-0">${g.homes.map((h) => card(h, g.order.get(h.id))).join('')}</div>
      </details>`).join('') || emptyState({ iconName: 'home', title: rows.length ? 'لا توجد نتائج' : 'لم تتم إضافة أي أسرة بعد' });
    if (!pins) return;
    pins.clearLayers();
    list.filter((h) => h.lat != null).forEach((h) => {
      const dot = L.circleMarker([h.lat, h.lng], { radius: 9, color: '#fff', weight: 2, fillColor: '#F37021', fillOpacity: 1 })
      .bindTooltip(`<span dir="rtl"><b>${esc(h.family_name)}</b> · ${h.census_people.length}</span>`, { permanent: true, direction: 'top', offset: [0, -8] })
      .on('click', () => details(h.id)).addTo(pins);
      const label = dot.getTooltip().getElement();
      if (label) { label.style.cssText += ';pointer-events:auto;cursor:pointer'; label.onclick = (e) => { e.stopPropagation(); details(h.id); }; }
    });
  }

  async function fetchAll() {
    const out = [];
    for (let from = 0; ; from += 500) {
      const { data, error } = await sb.from('census_households').select('*, census_people(*)').order('family_name').order('id').range(from, from + 499);
      if (error) throw error;
      out.push(...data);
      if (data.length < 500) return out;
    }
  }

  async function fetchSectors() {
    const { data, error } = await sb.from('census_sectors').select('*').order('name');
    ready = !error;
    // before the SQL file is run the screen keeps working with a typed sector name
    if (error && !['42P01', 'PGRST205'].includes(error.code)) toast(error.message, 'err');
    sectors = data || [];
    q('#cSectors').classList.toggle('hidden', !ready);
  }
  function paintSectors() {
    if (!map) return;
    outlines?.remove(); outlines = drawSectors(L, map, sectors);
  }

  async function show() {
    try { [rows] = await Promise.all([fetchAll(), fetchSectors()]); }
    catch (e) { q('#cList').innerHTML = errorState(e.message, 'data-retry'); return toast(e.message, 'err'); }
    if (!map) {
      try {
        L = await loadLeaflet();
        let view = DEFAULT_VIEW;
        try { view = JSON.parse(localStorage.getItem('tyad_census_view')) || view; } catch {}
        map = baseMap(L, q('#cMap'), view); pins = L.layerGroup().addTo(map);
        // long press on touch screens, right click on a computer
        map.on('contextmenu', (e) => { window.getSelection()?.removeAllRanges(); editor({ lat: e.latlng.lat, lng: e.latlng.lng }); });
        map.on('moveend', () => { try { localStorage.setItem('tyad_census_view', JSON.stringify({ c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() })); } catch {} });
      } catch { q('#cMap').innerHTML = '<p class="text-center text-slate-500 font-bold py-20">تعذر تحميل الخريطة. تحقق من الاتصال</p>'; }
    }
    map?.invalidateSize();
    paintSectors();
    const located = rows.filter((h) => h.lat != null);
    if (map && !fitted && located.length) { map.fitBounds(located.map((h) => [h.lat, h.lng]), { padding: [40, 40], maxZoom: 18 }); fitted = true; }
    draw();
  }

  function details(id) {
    const h = rows.find((x) => x.id === id); if (!h) return;
    const year = new Date().getFullYear();
    const line = (l, v) => v ? `<p class="text-sm"><span class="text-slate-400 font-bold">${l}: </span>${esc(v)}</p>` : '';
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-3">عائلة ${esc(h.family_name)} <span class="text-slate-400">(${h.census_people.length} أفراد)</span></h3>
      <div class="space-y-1">${line('رب الأسرة', h.head_name)}${line('الهاتف', h.phone)}${line('الحي', h.area)}${line('الدخل', INCOME[h.income])}${line('الحاجيات', h.needs.join('، '))}${line('ملاحظات', h.notes)}${line('تاريخ الإحصاء', fmtDate(h.visit_date))}</div>
      <div class="mt-3 space-y-2">${h.census_people.map((p) => `<div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <p class="text-sm font-black text-tyadDark">${esc(p.full_name || p.relation || 'فرد')}</p>
          <p class="text-xs text-slate-500">${esc([p.relation, p.sex === 'm' ? 'ذكر' : p.sex === 'f' ? 'أنثى' : '', p.birth_year ? `${p.birth_exact === false ? '≈ ' : ''}${year - p.birth_year} سنة${p.birth_exact ? ' (مؤكد)' : ''}` : '', p.schooling, p.grade, p.school].filter(Boolean).join(' • '))}</p>
          <div class="flex flex-wrap gap-1 mt-1">${p.chronic ? badge('مرض مزمن', 'red') : ''}${p.needs_medicine ? badge('أدوية بانتظام', 'orange') : ''}${p.disability ? badge('إعاقة', 'orange') : ''}${p.orphan ? badge('يتيم', 'blue') : ''}${p.widow ? badge('أرمل(ة)', 'blue') : ''}</div>
          ${p.health_note ? `<p class="text-xs text-slate-700 mt-1">${esc(p.health_note)}</p>` : ''}</div>`).join('')}</div>
      <div class="flex gap-2 mt-4"><button id="dEdit" class="btn btn-add flex-1">تعديل</button><button id="dDel" class="btn bg-red-50 text-red-600">حذف</button></div>`);
    m.querySelector('#dEdit').onclick = () => { close(); editor(h); };
    m.querySelector('#dDel').onclick = async () => {
      if (!confirm(`حذف عائلة ${h.family_name} وكل أفرادها نهائياً؟`)) return;
      const { error } = await sb.from('census_households').delete().eq('id', h.id);
      if (error) return toast(error.message, 'err');
      close(); toast('تم الحذف'); show();
    };
  }

  function editor(h = {}) {
    let pos = h.lat != null ? [h.lat, h.lng] : null, mini, pin;
    const check = (cls, label, on) => `<label class="flex items-center gap-1.5 text-xs font-bold"><input type="checkbox" class="${cls}" ${on ? 'checked' : ''}> ${label}</label>`;
    const person = (p = {}) => `<div data-id="${p.id || ''}" class="person bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2">
      <div class="grid grid-cols-2 gap-2"><input class="inp pName" placeholder="الاسم" value="${esc(p.full_name || '')}"><select class="inp pRel">${options(same(RELATIONS), p.relation, 'الصلة')}</select>
      <select class="inp pSex">${options([['m', 'ذكر'], ['f', 'أنثى']], p.sex, 'الجنس')}</select><input class="inp pYear" type="number" inputmode="numeric" min="1900" max="${new Date().getFullYear()}" placeholder="سنة الازدياد" value="${p.birth_year || ''}">
      <div class="col-span-2 flex flex-wrap justify-end gap-3">${check('pExact', 'سنة مؤكدة', p.birth_exact === true)}${check('pApprox', 'سنة تقريبية', p.birth_exact === false)}</div>
      <select class="inp pSchool col-span-2">${options(same(SCHOOLING), p.schooling, 'التمدرس')}</select></div>
      <div class="study grid grid-cols-2 gap-2 ${p.schooling === 'يدرس' ? '' : 'hidden'}"><select class="inp pGrade">${options(same(GRADES), p.grade, 'المستوى')}</select><input class="inp pSchoolName" placeholder="المؤسسة" value="${esc(p.school || '')}"></div>
      <div class="flex flex-wrap gap-3">${check('pOrphan', 'يتيم', p.orphan)}${check('pWidow', 'أرمل(ة)', p.widow)}</div>
      <div class="space-y-2"><div class="flex flex-wrap gap-3">${check('pChronic', 'مرض مزمن', p.chronic)}${check('pMed', 'أدوية بانتظام', p.needs_medicine)}${check('pDis', 'إعاقة', p.disability)}</div>
      <input class="inp pNote" maxlength="200" placeholder="ملاحظة صحية (عند الضرورة فقط)" value="${esc(p.health_note || '')}"></div>
      <button type="button" data-rmp class="text-xs font-bold text-red-600">إزالة هذا الفرد</button></div>`;
    const members = (h.census_people || []).map((p) => ({ ...p }));
    // older records typed the head in a separate field: carry that name into the members list
    if (h.head_name && !members.some((p) => p.relation === RELATIONS[0])) {
      const match = members.find((p) => p.full_name === h.head_name);
      if (match) match.relation = RELATIONS[0]; else members.unshift({ full_name: h.head_name, relation: RELATIONS[0] });
    }
    if (!members.length) members.push({ relation: RELATIONS[0] });
    const { el: m } = modal(`<h3 class="font-black text-tyadDark mb-2">${h.id ? 'تعديل الأسرة' : 'أسرة جديدة'}</h3>
      <div class="space-y-3">
      <div class="grid grid-cols-2 gap-2">
        <div><label class="lbl">اسم العائلة *</label><input id="fam" class="inp" value="${esc(h.family_name || '')}"></div>
        <div><label class="lbl">الهاتف</label><input id="tel" class="inp" type="tel" dir="ltr" value="${esc(h.phone || '')}"></div>
        <div><label class="lbl">الحي</label>${ready
          ? `<select id="area" class="inp">${options(same([...new Set([...sectors.map((s) => s.name), ...(h.area ? [h.area] : [])])]), h.area)}</select>`
          : `<input id="area" class="inp" value="${esc(h.area || '')}">`}
          <button type="button" id="areaHint" class="hidden text-[11px] font-bold text-orange-600 mt-1"></button></div>
        <div><label class="lbl">الدخل</label><select id="inc" class="inp">${options(Object.entries(INCOME), h.income)}</select></div>
        <div><label class="lbl">تاريخ الإحصاء</label><input id="vd" type="date" class="inp" value="${esc(h.visit_date || new Date().toLocaleDateString('sv-SE'))}"></div>
      </div>
      <div><label class="lbl">موقع المنزل (اضغط على الخريطة)</label><div id="mini" dir="ltr" class="h-56 rounded-xl relative z-0" style="isolation:isolate"></div>
        <button type="button" id="here" class="btn bg-slate-100 text-xs mt-2">أنا أمام المنزل: استعمل موقعي</button></div>
      <div><label class="lbl">أفراد الأسرة</label><div id="ppl" class="space-y-2">${members.map(person).join('')}</div>
        <button type="button" id="addP" class="btn bg-slate-100 text-xs mt-2">${icon('user-plus', 'w-4 h-4')}<span>إضافة فرد</span></button></div>
      <div><label class="lbl">الحاجيات</label><div class="grid grid-cols-2 gap-2">${NEEDS.map((n) => `<label class="flex items-center gap-1.5 text-xs font-bold"><input type="checkbox" class="need" value="${esc(n)}" ${h.needs?.includes(n) ? 'checked' : ''}> ${n}</label>`).join('')}</div></div>
      <div><label class="lbl">ملاحظات</label><textarea id="notes" rows="2" class="inp">${esc(h.notes || '')}</textarea></div>
      <button id="save" class="btn btn-add w-full">حفظ</button></div>`, 'max-w-xl');
    const f = (s) => m.querySelector(s);
    // a long form must not vanish by touching outside it
    m.parentElement.addEventListener('mousedown', (e) => { if (e.target === m.parentElement) e.stopImmediatePropagation(); }, true);
    f('#ppl').onchange = (e) => {
      const t = e.target, p = t.closest('.person');
      if (t.matches('.pSchool')) p.querySelector('.study').classList.toggle('hidden', t.value !== 'يدرس');
      if (t.checked && t.matches('.pExact, .pApprox')) p.querySelector(t.matches('.pExact') ? '.pApprox' : '.pExact').checked = false;
    };
    f('#addP').onclick = () => { f('#ppl').insertAdjacentHTML('beforeend', person()); };
    f('#ppl').onclick = (e) => { if (e.target.closest('[data-rmp]')) e.target.closest('.person').remove(); };

    // the pin chooses the sector, unless one was already saved or picked by hand (then it only suggests)
    let manual = !!h.area;
    const suggest = () => {
      const found = ready && pos ? sectorAt(pos, sectors) : null, field = f('#area'), hint = f('#areaHint');
      if (ready && !manual) field.value = found || '';
      hint.classList.toggle('hidden', !found || field.value === found);
      hint.textContent = found ? `الموقع داخل حي ${found}: اضغط لاختياره` : '';
    };
    f('#area').onchange = () => { manual = f('#area').value !== ''; suggest(); };
    f('#areaHint').onclick = () => { f('#area').value = sectorAt(pos, sectors); manual = true; suggest(); };
    const place = (p) => { pos = p; suggest(); if (!mini) return; pin ? pin.setLatLng(p) : (pin = L.circleMarker(p, { radius: 9, color: '#fff', weight: 2, fillColor: '#F37021', fillOpacity: 1 }).addTo(mini)); };
    if (L) {
      mini = baseMap(L, f('#mini'), pos ? { c: pos, z: 18 } : { c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() });
      drawSectors(L, mini, sectors);
      if (pos) place(pos);
      mini.on('click', (e) => place([e.latlng.lat, e.latlng.lng]));
      setTimeout(() => mini.invalidateSize(), 50);
    }
    f('#here').onclick = async () => { try { place(await myPosition()); mini?.setView(pos, 18); } catch (e) { toast(e.message, 'err'); } };

    f('#save').onclick = async () => {
      if (!f('#fam').value.trim()) return toast('اسم العائلة مطلوب', 'err');
      const val = (n, s) => n.querySelector(s).value.trim() || null, on = (n, s) => n.querySelector(s).checked;
      const people = [...m.querySelectorAll('.person')].map((n) => ({
        id: n.dataset.id || null, birth_exact: on(n, '.pExact') ? true : on(n, '.pApprox') ? false : null,
        grade: val(n, '.pSchool') === 'يدرس' ? val(n, '.pGrade') : null, school: val(n, '.pSchool') === 'يدرس' ? val(n, '.pSchoolName') : null,
        full_name: val(n, '.pName'), relation: val(n, '.pRel'), sex: val(n, '.pSex'), birth_year: Number(val(n, '.pYear')) || null, schooling: val(n, '.pSchool'),
        orphan: on(n, '.pOrphan'), widow: on(n, '.pWidow'), chronic: on(n, '.pChronic'), needs_medicine: on(n, '.pMed'), disability: on(n, '.pDis'), health_note: val(n, '.pNote'),
      }));
      const heads = people.filter((p) => p.relation === RELATIONS[0]);
      if (heads.length !== 1 || !heads[0].full_name) return toast('حدد رب أسرة واحداً مع اسمه', 'err');
      if (people.some((p) => !p.sex)) return toast('حدد جنس كل فرد', 'err');
      if (people.some((p) => p.schooling === 'يدرس' && !p.full_name)) return toast('أدخل اسم كل تلميذ', 'err');
      const house = {
        id: h.id || null, updated_at: h.updated_at || null, family_name: f('#fam').value.trim(), head_name: heads[0].full_name, phone: normalizePhone(f('#tel').value) || null, area: val(m, '#area'),
        lat: pos?.[0] ?? null, lng: pos?.[1] ?? null, income: f('#inc').value || null,
        needs: [...m.querySelectorAll('.need:checked')].map((c) => c.value), notes: val(m, '#notes'), visit_date: f('#vd').value || null,
      };
      const btn = f('#save'); busy(btn, true, 'جارٍ الحفظ...');
      const { error } = await sb.rpc('census_save', { h: house, people });
      if (error) { busy(btn, false); return toast(error.message, 'err'); }
      mini?.remove(); m.parentElement.remove(); toast('تم الحفظ'); show();
    };
  }

  q('#cAdd').onclick = () => editor();
  q('#cSectors').onclick = () => manageSectors({
    L, sectors: () => sectors, households: () => rows, reload: show,
    newMap: (node) => baseMap(L, node, { c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() }),
  });
  // remember which folders are open (not while searching, which opens all of them)
  q('#cList').addEventListener('toggle', (e) => {
    if (q('#cSearch').value.trim()) return;
    e.target.open ? openFolders.add(e.target.dataset.folder) : openFolders.delete(e.target.dataset.folder);
  }, true);
  q('#cSearch').oninput = draw;
  q('#cFilter').onchange = draw;
  q('#cList').onclick = (e) => {
    if (e.target.closest('[data-retry]')) return show();
    const b = e.target.closest('[data-id]'); if (b) details(b.dataset.id);
  };
  return { show };
}
