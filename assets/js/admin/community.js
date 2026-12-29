import { sb } from '../supabase.js';
import { esc, toast, upload, fmtDate, waNum, busy } from '../ui.js';
import { modal } from './modal.js';
import { showActivityReport, regenActivityReport } from './statements.js';
import { mountYearBar, inYears, registerYears, yearsLabel } from './years.js';
import { icon, brandIcon, badge, actBtn, toolBtn, pageHeader, emptyState, loadingState } from './ds.js';

export function mount(el, ctx) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="card !p-3.5 sm:!p-4"><div id="yearBar"></div></div>
    <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <div class="space-y-3 min-w-0">
        <div class="card !p-3.5 flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('camera', 'w-4 h-4 text-tyadBlue')}<span>الأنشطة والإنجازات</span></h3>
          <div class="flex flex-wrap gap-2">
            <button id="fillRep" class="btn btn-pdf hidden" title="الأنشطة بدون تقرير لا يستطيع المنخرطون تحميل تقريرها"></button>
            ${toolBtn('add', { id: 'addAct', label: 'نشاط جديد' })}
          </div>
        </div>
        <div id="acts" class="space-y-2.5">${loadingState('جارٍ تحميل الأنشطة...')}</div>
      </div>
      <div class="space-y-3 min-w-0">
        <div class="card !p-3.5 flex items-center justify-between gap-2">
          <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('lightbulb', 'w-4 h-4 text-tyadOrange')}<span>صندوق الأفكار</span></h3>
          <span id="cnt"></span>
        </div>
        <div id="ideas" class="space-y-2.5">${loadingState('جارٍ تحميل الأفكار...')}</div>
      </div>
    </div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let acts = [], ideas = [];
  const yearBar = mountYearBar(q('#yearBar'), () => draw());

  async function show() {
    const [a, i] = await Promise.all([
      sb.from('activities').select('*').order('created_at', { ascending: false }),
      sb.from('ideas').select('*').order('created_at', { ascending: false })
    ]);
    acts = a.data || [];
    ideas = i.data || [];
    registerYears([...acts.map((x) => x.activity_date || x.created_at), ...ideas.map((x) => x.created_at)]);
    yearBar.refresh();
    draw();
    ctx.refreshBadges();
  }

  function draw() {
    const shownActs = acts.filter((x) => inYears(x.activity_date || x.created_at));
    const shownIdeas = ideas.filter((x) => inYears(x.created_at));
    const unreadCount = shownIdeas.filter((x) => !x.is_read).length;

    q('#headHost').innerHTML = pageHeader({
      iconName: 'megaphone',
      title: 'الأنشطة والأفكار',
      subtitle: `إدارة الأنشطة المنشورة وصندوق أفكار الزوار — الفترة: ${yearsLabel()}`,
      countHtml: `${badge(`${shownActs.length} نشاط`, 'blue')}${unreadCount ? badge(`${unreadCount} فكرة جديدة`, 'orange') : ''}`,
    });

    q('#acts').innerHTML = shownActs.map((x) => {
      const n = (x.photos?.length ? x.photos : x.photo_url ? [x.photo_url] : []).length;
      return `<article class="ds-record-card" data-t="activities" data-id="${x.id}">
        <div class="flex items-center gap-3 min-w-0">
          ${x.photo_url
            ? `<img src="${esc(x.photo_url)}" class="w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-200" alt="">`
            : `<div class="w-14 h-14 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">${icon('image', 'w-5 h-5')}</div>`}
          <div class="flex-1 min-w-0">
            <p class="font-black text-tyadDark text-sm truncate">${esc(x.title)}</p>
            <p class="text-[11px] text-slate-500 font-semibold mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>${fmtDate(x.activity_date || x.created_at)}</span>
              ${x.location ? `<span>• ${esc(x.location)}</span>` : ''}
              <span class="inline-flex items-center gap-1">${icon('image', 'w-3 h-3')} ${n}</span>
            </p>
          </div>
        </div>
        <div class="ds-card-actions">
          ${actBtn('pdf', { attrs: 'data-report', title: 'تقرير النشاط (PDF)', iconOnly: false })}
          ${actBtn('edit', { attrs: 'data-edit', iconOnly: false })}
          ${actBtn('delete', { attrs: 'data-del' })}
        </div>
      </article>`;
    }).join('') || emptyState({ iconName: 'camera', title: 'لا توجد أنشطة خلال هذه الفترة' });

    const missing = acts.filter((x) => !x.report_url || !x.report_img_url);
    q('#fillRep').classList.toggle('hidden', !missing.length);
    q('#fillRep').innerHTML = `${icon('pdf', 'w-4 h-4')}<span>إنشاء التقارير الناقصة (${missing.length})</span>`;

    q('#cnt').innerHTML = badge(`${unreadCount} غير مقروءة / ${shownIdeas.length}`, unreadCount ? 'orange' : 'slate');
    q('#ideas').innerHTML = shownIdeas.map((x) => `
      <article class="ds-record-card ${x.is_read ? 'opacity-85' : '!border-orange-200 bg-orange-50/20'}" data-t="ideas" data-id="${x.id}">
        <div class="flex items-start justify-between gap-2">
          <p class="text-sm text-slate-800 leading-relaxed flex-1 break-words">${esc(x.text)}</p>
          ${x.is_read ? badge('مقروء', 'slate') : badge('جديد', 'orange')}
        </div>
        <div class="ds-card-actions justify-between">
          <div class="text-xs text-slate-500 font-semibold flex flex-wrap items-center gap-1.5">
            <span>${esc(x.name || 'مجهول')}</span>
            ${x.phone ? `<a class="text-tyadGreen inline-flex items-center" target="_blank" rel="noopener" href="https://wa.me/${waNum(x.phone)}" title="واتساب">${brandIcon('fa-whatsapp', 'text-sm')}</a>` : ''}
            <span>• ${fmtDate(x.created_at)}</span>
          </div>
          <div class="flex items-center gap-1.5">
            ${actBtn(x.is_read ? 'unread' : 'read', { attrs: 'data-toggle-read', label: x.is_read ? 'غير مقروء' : 'تحديد كمقروء', iconOnly: false })}
            ${actBtn('delete', { attrs: 'data-del' })}
          </div>
        </div>
      </article>`).join('') || emptyState({ iconName: 'lightbulb', title: 'لا توجد أفكار خلال هذه الفترة' });
  }

  el.onclick = async (e) => {
    const row = e.target.closest('[data-id]'); if (!row) return;
    if (row.dataset.t === 'activities') {
      if (e.target.closest('[data-report]')) return showActivityReport(acts.find((x) => x.id === row.dataset.id), show);
      if (e.target.closest('[data-edit]')) return editor(row.dataset.id);
    }
    if (row.dataset.t === 'ideas' && e.target.closest('[data-toggle-read]')) {
      const btn = e.target.closest('[data-toggle-read]');
      const item = ideas.find((x) => x.id === row.dataset.id);
      if (!item) return;
      busy(btn, true, '...');
      const { error } = await sb.from('ideas').update({ is_read: !item.is_read }).eq('id', item.id);
      if (error) { busy(btn, false); return toast(error.message, 'err'); }
      return show();
    }
    const b = e.target.closest('[data-del]'); if (!b || !confirm('حذف؟')) return;
    const { error } = await sb.from(row.dataset.t).delete().eq('id', row.dataset.id);
    error ? toast(error.message, 'err') : show();
  };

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
      <button id="save" class="btn btn-add w-full">${id ? 'حفظ' : 'نشر على الصفحة الرئيسية'}</button></div>`, 'max-w-lg');
    const $$ = (x) => m.querySelector(x);
    const gal = () => { $$('#gal').innerHTML = photos.map((u, i) => `<div class="relative"><img src="${esc(u)}" class="w-16 h-16 rounded-lg object-cover border ${i === 0 ? 'border-tyadGreen border-2' : ''}" alt=""><button type="button" data-rm="${i}" aria-label="إزالة الصورة" class="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center">${icon('x', 'w-3 h-3')}</button></div>`).join('') || '<span class="text-xs text-slate-400">لا توجد صور</span>'; };
    gal(); $$('#gal').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { photos.splice(+b.dataset.rm, 1); gal(); } };
    $$('#save').onclick = async () => {
      const title = $$('#t').value.trim(); if (!title) return toast('العنوان مطلوب', 'err');
      const btn = $$('#save'); busy(btn, true, 'جارٍ الحفظ...');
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
  q('#fillRep').onclick = async () => {
    const todo = acts.filter((x) => !x.report_url || !x.report_img_url), btn = q('#fillRep');
    if (!todo.length) return;
    let ok = 0;
    for (let i = 0; i < todo.length; i++) {
      busy(btn, true, `جارٍ الإنشاء ${i + 1}/${todo.length}...`);
      if (await regenActivityReport(todo[i].id)) ok++;
    }
    busy(btn, false); toast(`تم إنشاء ${ok} من ${todo.length} تقرير`, ok === todo.length ? 'ok' : 'err'); await show();
  };
  return { show };
}
