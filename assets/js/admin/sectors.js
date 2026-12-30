// Sectors (الأحياء) of the douar register: geometry, ordering by location, and the management window.
import { sb } from '../supabase.js';
import { esc, toast, busy } from '../ui.js';
import { modal } from './modal.js';

const COLORS = ['#1D63B8', '#16a34a', '#9333ea', '#dc2626', '#0891b2', '#ca8a04', '#db2777', '#4f46e5'];
export const colorOf = (i) => COLORS[i % COLORS.length];

function inside([y, x], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const size = (ring) => Math.abs(ring.reduce((s, [y, x], i) => { const [y2, x2] = ring[(i + 1) % ring.length]; return s + x * y2 - x2 * y; }, 0));
/** Name of the sector containing the point; when outlines overlap, the smallest one wins. */
export const sectorAt = (pos, sectors) => sectors.filter((s) => s.outline.length > 2 && inside(pos, s.outline)).sort((a, b) => size(a.outline) - size(b.outline))[0]?.name || null;

const dist = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180));
/** Walking order: start at the point farthest from the middle, then always take the nearest one left. */
export function byPath(items, pos) {
  if (items.length < 2) return [...items];
  const mid = [0, 1].map((k) => items.reduce((s, it) => s + pos(it)[k], 0) / items.length);
  const left = [...items];
  let at = left.reduce((best, it, i) => (dist(pos(it), mid) > dist(pos(left[best]), mid) ? i : best), 0);
  const out = left.splice(at, 1);
  while (left.length) {
    const from = pos(out[out.length - 1]);
    at = left.reduce((best, it, i) => (dist(pos(it), from) < dist(pos(left[best]), from) ? i : best), 0);
    out.push(...left.splice(at, 1));
  }
  return out;
}

/** Draws the outlines (with names) on a map; returns the layer. */
export function drawSectors(L, map, sectors, skip) {
  const layer = L.layerGroup().addTo(map);
  sectors.forEach((s, i) => {
    if (s.id === skip || s.outline.length < 3) return;
    const shape = L.polygon(s.outline, { color: colorOf(i), weight: 2, fillOpacity: 0.08, interactive: false }).addTo(layer);
    // the name sits above the outline so it does not cover the house names
    const box = shape.getBounds();
    L.tooltip({ permanent: true, direction: 'top' }).setLatLng([box.getNorth(), box.getCenter().lng])
      .setContent(`<b dir="rtl" style="color:${colorOf(i)}">${esc(s.name)}</b>`).addTo(layer);
  });
  return layer;
}

/** Sector list window. `ctx` gives the current data and `reload`, which fetches it again. */
export function manageSectors(ctx) {
  const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-3">الأحياء</h3><div id="sBody" class="space-y-3"></div>`);
  const q = (s) => m.querySelector(s);

  function assignable() {
    const names = new Set(ctx.sectors().map((s) => s.name));
    return ctx.households().filter((h) => h.lat != null && !names.has(h.area))
      .map((h) => ({ id: h.id, area: sectorAt([h.lat, h.lng], ctx.sectors()) })).filter((x) => x.area);
  }
  function draw() {
    const sectors = ctx.sectors(), rows = ctx.households(), names = new Set(sectors.map((s) => s.name));
    const unknown = [...new Set(rows.map((h) => h.area?.trim()).filter((a) => a && !names.has(a)))];
    const n = assignable().length;
    q('#sBody').innerHTML = `
      <div class="flex gap-2"><input id="sName" class="inp flex-1" maxlength="60" placeholder="اسم الحي"><button id="sAdd" class="btn btn-add">إضافة</button></div>
      <div class="space-y-2">${sectors.map((s, i) => `<div data-id="${s.id}" class="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <span class="w-3 h-3 rounded-full shrink-0" style="background:${colorOf(i)}"></span>
          <span class="flex-1 text-sm font-black text-tyadDark">${esc(s.name)} <span class="text-slate-400 font-bold">(${rows.filter((h) => h.area === s.name).length})</span></span>
          <button data-edit class="btn bg-slate-200 text-xs">${s.outline.length > 2 ? 'تعديل الحدود' : 'رسم الحدود'}</button>
          <button data-del class="btn bg-red-50 text-red-600 text-xs">حذف</button></div>`).join('') || '<p class="text-sm text-slate-500 font-bold text-center">لا توجد أحياء بعد</p>'}</div>
      ${unknown.length ? `<div><p class="lbl">أسماء مكتوبة سابقاً وغير موجودة في اللائحة (اضغط لإضافتها)</p><div class="flex flex-wrap gap-2">${unknown.map((a) => `<button data-name="${esc(a)}" class="btn bg-slate-100 text-xs">+ ${esc(a)}</button>`).join('')}</div></div>` : ''}
      <button id="sAssign" class="btn bg-slate-100 w-full" ${n ? '' : 'disabled'}>توزيع الأسر على الأحياء حسب الخريطة (${n})</button>`;
  }
  const refresh = async () => { await ctx.reload(); draw(); };
  async function add(name) {
    name = name.trim();
    if (!name) return toast('اكتب اسم الحي', 'err');
    const { error } = await sb.from('census_sectors').insert({ name });
    if (error) return toast(error.code === '23505' ? 'هذا الحي موجود' : error.message, 'err');
    await refresh();
  }

  function edit(sector) {
    const ring = sector.outline.map((p) => [...p]);
    const { el: w, close: done } = modal(`<h3 class="font-black text-tyadDark mb-2">حدود الحي</h3>
      <div class="space-y-3"><div><label class="lbl">الاسم</label><input id="eName" class="inp" maxlength="60" value="${esc(sector.name)}"></div>
      <p class="text-xs text-slate-500 font-bold">اضغط على الخريطة على أركان الحي بالترتيب (3 نقاط على الأقل)</p>
      <div id="eMap" dir="ltr" class="h-80 rounded-xl relative z-0" style="isolation:isolate"></div>
      <div class="flex gap-2"><button id="eUndo" class="btn bg-slate-100 text-xs flex-1">تراجع عن آخر نقطة</button><button id="eClear" class="btn bg-slate-100 text-xs flex-1">مسح الحدود</button></div>
      <button id="eSave" class="btn btn-add w-full">حفظ</button></div>`, 'max-w-xl');
    const f = (s) => w.querySelector(s), L = ctx.L;
    w.parentElement.addEventListener('mousedown', (e) => { if (e.target === w.parentElement) e.stopImmediatePropagation(); }, true);
    if (L) {
      const map = ctx.newMap(f('#eMap'));
      drawSectors(L, map, ctx.sectors(), sector.id);
      ctx.households().filter((h) => h.lat != null).forEach((h) => L.circleMarker([h.lat, h.lng], { radius: 4, color: '#fff', weight: 1, fillColor: '#F37021', fillOpacity: 1, interactive: false }).addTo(map));
      const own = L.layerGroup().addTo(map);
      const paint = () => {
        own.clearLayers();
        if (ring.length > 1) L.polygon(ring, { color: '#F37021', weight: 3, interactive: false }).addTo(own);
        ring.forEach((p) => L.circleMarker(p, { radius: 5, color: '#F37021', fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(own));
      };
      map.on('click', (e) => { ring.push([e.latlng.lat, e.latlng.lng]); paint(); });
      f('#eUndo').onclick = () => { ring.pop(); paint(); };
      f('#eClear').onclick = () => { ring.length = 0; paint(); };
      setTimeout(() => { map.invalidateSize(); if (ring.length > 1) map.fitBounds(ring, { padding: [30, 30] }); paint(); }, 50);
    }
    f('#eSave').onclick = async () => {
      const name = f('#eName').value.trim();
      if (!name) return toast('اكتب اسم الحي', 'err');
      if (ring.length && ring.length < 3) return toast('ارسم 3 نقاط على الأقل أو امسح الحدود', 'err');
      const btn = f('#eSave'); busy(btn, true, 'جارٍ الحفظ...');
      const { error } = await sb.from('census_sectors').update({ name, outline: ring }).eq('id', sector.id);
      if (error) { busy(btn, false); return toast(error.code === '23505' ? 'هذا الحي موجود' : error.message, 'err'); }
      done(); toast('تم الحفظ'); await refresh();
    };
  }

  m.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.id === 'sAdd') return add(q('#sName').value);
    if (b.dataset.name) return add(b.dataset.name);
    if (b.id === 'sAssign') {
      const list = assignable();
      if (!confirm(`تحديد حي ${list.length} أسرة حسب موقعها على الخريطة؟`)) return;
      busy(b, true, 'جارٍ التوزيع...');
      for (const name of new Set(list.map((x) => x.area))) {
        const { error } = await sb.from('census_households').update({ area: name }).in('id', list.filter((x) => x.area === name).map((x) => x.id));
        if (error) { toast(error.message, 'err'); break; }
      }
      return refresh();
    }
    const row = b.closest('[data-id]'), sector = row && ctx.sectors().find((s) => s.id === row.dataset.id);
    if (!sector) return;
    if (b.matches('[data-edit]')) return edit(sector);
    if (b.matches('[data-del]')) {
      if (!confirm(`حذف حي ${sector.name}؟ ستبقى أسره في السجل بدون حي.`)) return;
      const { error } = await sb.from('census_sectors').delete().eq('id', sector.id);
      if (error) return toast(error.message, 'err');
      await refresh();
    }
  };
  draw();
  return close;
}
