import { sb } from '../supabase.js';
import { esc, toast, upload, fmtDate, waNum, busy, attachLink } from '../ui.js';
import { modal } from './modal.js';
import { showActivityReport, regenActivityReport } from './statements.js';

export function mount(el, ctx) {
  el.innerHTML = `<div class="grid gap-5 lg:grid-cols-2">
    <div class="space-y-4"><div class="card flex items-center justify-between gap-2"><h2 class="font-black text-tyadDark"><i class="fa-solid fa-camera"></i> الأنشطة والإنجازات</h2>
      <button id="addAct" class="btn bg-tyadGreen text-white"><i class="fa-solid fa-plus"></i> نشاط جديد</button></div><div id="acts" class="space-y-2"></div></div>
    <div class="space-y-3"><div class="flex items-center justify-between"><h2 class="font-black text-tyadDark"><i class="fa-solid fa-lightbulb text-tyadOrange"></i> صندوق الأفكار</h2><span id="cnt" class="text-xs font-bold text-tyadOrange bg-orange-50 px-2.5 py-1 rounded-lg"></span></div><div id="ideas" class="space-y-2"></div></div></div>`;
  const q = (s) => el.querySelector(s);
  let acts = [];
  async function show() {
    const [a, i] = await Promise.all([sb.from('activities').select('*').order('created_at', { ascending: false }), sb.from('ideas').select('*').order('created_at', { ascending: false })]);
    acts = a.data || [];
    q('#acts').innerHTML = acts.map((x) => { const n = (x.photos?.length ? x.photos : x.photo_url ? [x.photo_url] : []).length;
      return `<div class="card !p-3 flex items-center gap-3" data-t="activities" data-id="${x.id}">${x.photo_url ? `<img src="${esc(x.photo_url)}" class="w-14 h-14 rounded-lg object-cover" alt="">` : '<div class="w-14 h-14 rounded-lg bg-slate-100"></div>'}
      <div class="flex-1 min-w-0"><p class="font-bold text-sm truncate">${esc(x.title)}</p><p class="text-[10px] text-slate-400">${fmtDate(x.activity_date || x.created_at)}${x.location ? ' • ' + esc(x.location) : ''} • <i class="fa-regular fa-images"></i> ${n}</p></div>
      <button data-report class="px-2 py-1.5 rounded-lg bg-blue-50 text-tyadBlue" title="تقرير النشاط (PDF)"><i class="fa-solid fa-file-pdf"></i></button>
      <button data-edit class="px-2 py-1.5 rounded-lg bg-slate-100" title="تعديل"><i class="fa-solid fa-pen"></i></button>
      <button data-del class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600" title="حذف"><i class="fa-solid fa-trash"></i></button></div>`; }).join('')
      || '<p class="text-center text-slate-400 py-8 text-sm">لا توجد أنشطة بعد</p>';
    q('#cnt').textContent = (i.data || []).length + ' أفكار';
    q('#ideas').innerHTML = (i.data || []).map((x) => `<div class="card !p-3 border-orange-100" data-t="ideas" data-id="${x.id}"><p class="text-sm leading-relaxed">${esc(x.text)}</p>
      <div class="flex items-center justify-between mt-2 text-xs text-slate-500"><span>${esc(x.name || 'مجهول')} ${x.phone ? `• <a class="text-tyadGreen" target="_blank" href="https://wa.me/${waNum(x.phone)}"><i class="fa-brands fa-whatsapp"></i></a>` : ''} • ${fmtDate(x.created_at)}</span><button data-del class="text-red-600"><i class="fa-solid fa-trash"></i></button></div></div>`).join('')
      || '<p class="text-center text-slate-400 py-10 text-sm">لا توجد أفكار بعد</p>';
    ctx.refreshBadges();
  }
  el.onclick = async (e) => {
    const row = e.target.closest('[data-id]'); if (!row) return;
    if (row.dataset.t === 'activities') {
      if (e.target.closest('[data-report]')) return showActivityReport(acts.find((x) => x.id === row.dataset.id), show);
      if (e.target.closest('[data-edit]')) return editor(row.dataset.id);
    }
    const b = e.target.closest('[data-del]'); if (!b || !confirm('حذف؟')) return;
    const { error } = await sb.from(row.dataset.t).delete().eq('id', row.dataset.id);
    error ? toast(error.message, 'err') : show();
  };

  // ----- activity editor: title, date, place, short text, full details, several photos -----
  function editor(id) {
    const r = acts.find((x) => x.id === id) || { photos: [] };
    let photos = [...(r.photos?.length ? r.photos : r.photo_url ? [r.photo_url] : [])];
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${id ? 'تعديل النشاط' : 'نشاط جديد'}</h3><div class="space-y-3">
      <div><label class="lbl">عنوان النشاط *</label><input id="t" class="inp" value="${esc(r.title || '')}"></div>
      <div class="grid grid-cols-2 gap-3"><div><label class="lbl">تاريخ النشاط</label><input id="dt" type="date" class="inp" value="${esc(r.activity_date || '')}"></div><div><label class="lbl">المكان</label><input id="loc" class="inp" value="${esc(r.location || '')}" placeholder="مثال: ملعب الدوار"></div></div>
      <div><label class="lbl">نبذة قصيرة (تظهر في الصفحة الرئيسية)</label><textarea id="d" rows="2" class="inp">${esc(r.description || '')}</textarea></div>
      <div><label class="lbl">التفاصيل الكاملة (تظهر عند فتح النشاط وفي التقرير)</label><textarea id="det" rows="6" class="inp">${esc(r.details || '')}</textarea></div>
      <div><label class="lbl">الصور (يمكن اختيار عدة صور — الأولى هي الغلاف)</label><div id="gal" class="flex flex-wrap gap-2 mb-2"></div><input id="p" type="file" accept="image/*" multiple class="text-xs w-full"></div>
      <label class="flex items-center gap-2 text-xs font-bold text-slate-700"><input id="mkrep" type="checkbox" checked> إنشاء تقرير PDF للنشاط بعد الحفظ</label>
      <button id="save" class="btn w-full bg-tyadGreen text-white">${id ? 'حفظ' : 'نشر على الصفحة الرئيسية'}</button></div>`, 'max-w-lg');
    const $$ = (x) => m.querySelector(x);
    const gal = () => { $$('#gal').innerHTML = photos.map((u, i) => `<div class="relative"><img src="${esc(u)}" class="w-16 h-16 rounded-lg object-cover border ${i === 0 ? 'border-tyadGreen border-2' : ''}" alt=""><button type="button" data-rm="${i}" class="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-red-600 text-white text-[10px]"><i class="fa-solid fa-xmark"></i></button></div>`).join('') || '<span class="text-xs text-slate-400">لا توجد صور</span>'; };
    gal(); $$('#gal').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { photos.splice(+b.dataset.rm, 1); gal(); } };
    $$('#save').onclick = async () => {
      const title = $$('#t').value.trim(); if (!title) return toast('العنوان مطلوب', 'err');
      const btn = $$('#save'); busy(btn, true);
      try {
        const files = [...$$('#p').files]; for (const f of files) photos.push(await upload(f, 'activities'));
        const payload = { title, activity_date: $$('#dt').value || null, location: $$('#loc').value.trim() || null, description: $$('#d').value.trim() || null, details: $$('#det').value.trim() || null,
          photos, photo_url: photos[0] || null, report_url: null, report_img_url: null };
        const { data: saved, error } = await (id ? sb.from('activities').update(payload).eq('id', id) : sb.from('activities').insert(payload)).select('id').single();
        if (error) throw error; const mk = $$('#mkrep').checked; close(); toast('تم الحفظ'); await show();
        if (mk) { await regenActivityReport(saved.id); show(); }
      } catch (err) { toast(err.message, 'err'); busy(btn, false); }
    };
  }
  q('#addAct').onclick = () => editor();
  return { show };
}
