import { sb } from '../supabase.js';
import { esc, toast, fmtDate, fmtDateTime, upload, normalizePhone, dateOnly, busy } from '../ui.js';
import { store, loadMembers, approved, pending, code, expiryOf, isExpired, isActive } from './store.js';
import { POSITIONS } from './permissions.js';
import { modal } from './modal.js';
import { accountModal } from './account.js';
import { showReceipt, showCard, regenerate } from './documents.js';
import { exportXlsx, exportPdf } from './export.js';

const FIELDS = ['full_name', 'cin', 'phone', 'birth_info', 'title', 'address', 'join_date', 'fee', 'paid', 'paid_at', 'board_position'];

export function mount(el, ctx) {
  el.innerHTML = `
  <div class="space-y-5">
    <div id="kpis" class="grid grid-cols-2 lg:grid-cols-4 gap-3"></div>
    <div id="pendingBox" class="hidden space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="font-black text-tyadDark text-sm sm:text-base"><i class="fa-solid fa-inbox text-tyadOrange"></i> طلبات الانخراط الجديدة <span id="pendingCnt" class="bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full mr-1"></span></h3>
      </div>
      <div id="pendingList" class="grid gap-3 md:grid-cols-2"></div>
    </div>
    <div class="card space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        ${ctx.can('members.edit') ? '<button id="addBtn" class="btn btn-add"><i class="fa-solid fa-plus"></i> إضافة منخرط</button>' : '<span></span>'}
        <div class="flex flex-wrap gap-2">
          <button id="xlsxBtn" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button>
          <button id="pdfBtn" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button>
          <button id="printBtn" class="btn btn-print"><i class="fa-solid fa-print"></i> طباعة</button>
        </div>
      </div>
      <div class="grid sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
        <input id="q" class="inp sm:col-span-2" placeholder="بحث بالاسم، البطاقة الوطنية، الهاتف...">
        <select id="fPaid" class="inp"><option value="">كل الحالات</option><option value="1">مؤدى</option><option value="0">غير مؤدى أو منتهي</option><option value="x">منتهية العضوية</option></select>
        <select id="sort" class="inp"><option value="desc">الأحدث أداءً أولاً</option><option value="asc">الأقدم أداءً أولاً</option></select>
        <select id="fTitle" class="inp sm:col-span-2"><option value="">كل الصفات</option><option>منخرط</option><option>عضو المكتب المسير</option><option>عضو نشيط</option><option>عضو شرفي</option></select></div></div>
    <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden"><div class="overflow-x-auto">
      <table class="w-full text-right text-xs sm:text-sm"><thead class="bg-slate-50 text-slate-600 border-b"><tr>
        <th class="py-3 px-3">المنخرط</th><th class="py-3 px-3">البطاقة / الهاتف</th><th class="py-3 px-3 hidden md:table-cell">الصفة</th><th class="py-3 px-3">الأداء وتاريخه</th><th class="py-3 px-3 text-center">إجراءات</th></tr></thead>
      <tbody id="mbody" class="divide-y divide-slate-100"></tbody></table></div>
      <p id="empty" class="hidden py-12 text-center text-slate-400 font-bold">لا توجد نتائج</p></div>
  </div>`;
  const q = (s) => el.querySelector(s);
  const canApprove = ctx.can('requests.approve') || ctx.can('payments.mark');

  function filtered() {
    const t = q('#q').value.trim().toLowerCase(), p = q('#fPaid').value, ti = q('#fTitle').value, dir = q('#sort').value === 'asc' ? 1 : -1;
    return approved().filter((m) => (!t || [m.full_name, m.cin, m.phone].join(' ').toLowerCase().includes(t)) && (p === '' || (p === 'x' ? isExpired(m) : String(isActive(m) ? 1 : 0) === p)) && (!ti || m.title === ti))
      .sort((a, b) => {
        if (a.paid_at && b.paid_at) return (a.paid_at < b.paid_at ? -1 : a.paid_at > b.paid_at ? 1 : a.member_no - b.member_no) * dir;
        if (a.paid_at) return -1; if (b.paid_at) return 1;
        return a.created_at < b.created_at ? 1 : -1;
      });
  }

  function render() {
    const a = approved(), paid = a.filter(isActive), pend = pending();
    const K = [['إجمالي الإنخراطات', a.length, 'fa-users', 'text-tyadDark', 'bg-blue-50 text-tyadBlue'], ['مؤدون', paid.length, 'fa-circle-check', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['في انتظار الأداء', a.length - paid.length, 'fa-hourglass-half', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'], ['مداخيل الإنخراط', a.reduce((s, m) => s + Number(m.fees_total || 0), 0) + ' د.م', 'fa-coins', 'text-tyadBlue', 'bg-indigo-50 text-indigo-600']];
    q('#kpis').innerHTML = K.map((k) => `<div class="card !p-4 flex items-center justify-between"><div><p class="text-xs text-slate-500 font-bold">${k[0]}</p><p class="text-2xl font-black ${k[3]} mt-1">${k[1]}</p></div><div class="w-11 h-11 rounded-xl ${k[4]} flex items-center justify-center text-lg"><i class="fa-solid ${k[2]}"></i></div></div>`).join('');

    const showPend = canApprove && pend.length > 0;
    q('#pendingBox').classList.toggle('hidden', !showPend);
    if (showPend) {
      q('#pendingCnt').textContent = pend.length;
      q('#pendingList').innerHTML = pend.map((m) => `<div class="card space-y-3 border-orange-200" data-req-id="${m.id}">
        <div class="flex gap-3"><div class="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 text-slate-300 text-xl">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : '<i class="fa-solid fa-user"></i>'}</div>
          <div class="min-w-0"><p class="font-extrabold text-tyadDark">${esc(m.full_name)}</p><p class="text-xs text-slate-500" dir="ltr">${esc(m.cin)} • ${esc(m.phone)}</p>
          <p class="text-xs mt-0.5">${m.pay_method === 'bank' ? '<i class="fa-solid fa-building-columns text-tyadBlue"></i> تحويل بنكي' : '<i class="fa-solid fa-money-bill-wave text-tyadGreen"></i> نقداً'} ${m.receipt_url ? `<a href="#" data-zoom="${esc(m.receipt_url)}" class="text-tyadBlue underline mr-2">عرض الوصل</a>` : ''}</p>
          <p class="text-[10px] text-slate-400">${fmtDateTime(m.created_at)}</p></div></div>
        <div class="flex gap-2">
          <button data-s="approved" data-paid="1" class="btn flex-1 bg-tyadGreen hover:bg-green-700 text-white text-xs">قبول + مؤدى</button>
          <button data-s="approved" data-paid="0" class="btn flex-1 bg-tyadBlue hover:bg-tyadDark text-white text-xs">قبول</button>
          <button data-s="rejected" data-paid="0" class="btn bg-red-50 hover:bg-red-100 text-red-600 text-xs">رفض</button>
        </div></div>`).join('');
    }

    const L = filtered(); q('#empty').classList.toggle('hidden', !!L.length);
    q('#mbody').innerHTML = L.map((m) => `<tr class="hover:bg-slate-50">
      <td class="py-2.5 px-3"><div class="flex items-center gap-2.5"><div class="w-10 h-10 rounded-full bg-blue-50 border overflow-hidden flex items-center justify-center font-black text-tyadBlue shrink-0">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc(m.full_name[0])}</div>
        <div><p class="font-extrabold text-tyadDark">${esc(m.full_name)}</p><p class="text-[10px] text-slate-400 font-mono">${code(m)}</p></div></div></td>
      <td class="py-2.5 px-3" dir="ltr"><p class="font-mono font-bold">${esc(m.cin)}</p><p class="text-slate-500">${esc(m.phone)}</p></td>
      <td class="py-2.5 px-3 hidden md:table-cell"><span class="bg-green-100 text-tyadGreen text-[10px] font-extrabold px-2 py-0.5 rounded-md">${esc(m.title)}</span>${m.board_position ? `<p class="text-[11px] font-bold text-tyadBlue mt-0.5"><i class="fa-solid fa-star"></i> ${esc(m.board_position)}</p>` : ''}</td>
      <td class="py-2.5 px-3">${isExpired(m) ? `<span class="bg-red-100 text-red-600 text-[11px] font-extrabold px-2.5 py-1 rounded-lg">منتهية</span><p class="text-[10px] text-slate-500 mt-1">${fmtDate(expiryOf(m))}</p>` : m.paid ? `<span class="bg-green-100 text-tyadGreen text-[11px] font-extrabold px-2.5 py-1 rounded-lg">مؤدى</span><p class="text-[10px] text-slate-500 mt-1">${fmtDate(m.paid_at)}</p><p class="text-[10px] text-slate-400">إلى ${fmtDate(expiryOf(m))}</p>` : '<span class="bg-orange-100 text-tyadOrange text-[11px] font-extrabold px-2.5 py-1 rounded-lg">غير مؤدى</span>'}</td>
      <td class="py-2.5 px-3"><div class="flex flex-wrap justify-center gap-1" data-id="${m.id}" style="min-width:75px">
        <button data-act="receipt" title="${m.paid ? 'الوصل' : 'يُصدر الوصل بعد الأداء'}" class="px-2 py-1.5 rounded-lg bg-blue-50 text-tyadBlue ${m.paid ? '' : 'opacity-40'}"><i class="fa-solid fa-receipt"></i></button>
        <button data-act="card" title="${m.paid ? 'البطاقة' : 'تُصدر البطاقة بعد الأداء'}" class="px-2 py-1.5 rounded-lg bg-green-50 text-tyadGreen ${m.paid ? '' : 'opacity-40'}"><i class="fa-solid fa-id-card"></i></button>
        ${ctx.can('payments.mark') ? `<button data-act="pay" title="تبديل الأداء" class="px-2 py-1.5 rounded-lg bg-amber-50 text-amber-700"><i class="fa-solid fa-coins"></i></button>` : ''}
        ${isExpired(m) && ctx.can('payments.mark') ? `<button data-act="renew" title="تجديد العضوية" class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600"><i class="fa-solid fa-rotate"></i></button>` : ''}
        ${ctx.can('members.edit') ? `<button data-act="edit" title="تعديل" class="px-2 py-1.5 rounded-lg bg-slate-100"><i class="fa-solid fa-pen"></i></button>` : ''}
        ${['president', 'site_admin'].includes(ctx.me.role) ? `<button data-act="account" title="الحساب" class="px-2 py-1.5 rounded-lg bg-indigo-50 text-indigo-600"><i class="fa-solid fa-key"></i></button>` : ''}
        ${ctx.can('members.delete') ? `<button data-act="del" title="حذف" class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600"><i class="fa-solid fa-trash"></i></button>` : ''}</div></td></tr>`).join('');
  }
  async function reload() { await loadMembers(); render(); ctx.refreshBadges(); }
  const fail = (e) => toast(e.message, 'err');

  q('#pendingList').onclick = async (e) => {
    const z = e.target.closest('[data-zoom]');
    if (z) { e.preventDefault(); return modal(`<img src="${esc(z.dataset.zoom)}" class="w-full rounded-xl" alt="">`, 'max-w-2xl'); }
    const b = e.target.closest('[data-s]'); if (!b) return;
    if (b.dataset.s === 'rejected' && !confirm('رفض هذا الطلب؟')) return;
    const id = b.closest('[data-req-id]').dataset.reqId, paid = b.dataset.paid === '1';
    busy(b, true, 'جارٍ...');
    const { error } = await sb.from('members').update({ status: b.dataset.s, paid }).eq('id', id);
    if (error) { busy(b, false); return fail(error); }
    toast('تم'); await reload();
    if (paid && b.dataset.s === 'approved') await regenerate(id);
  };

  function openEditor(id) {
    const m = store.members.find((x) => x.id === id) || { title: 'منخرط', fee: 50, paid: true, join_date: new Date().toISOString().slice(0, 10), address: 'دوار تسيرة، جماعة كماسة' };
    const { el: f, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${id ? 'تعديل بيانات المنخرط' : 'إضافة منخرط'}</h3>
      <div class="grid grid-cols-2 gap-3">
        <div class="col-span-2"><label class="lbl">الاسم الكامل *</label><input name="full_name" class="inp"></div>
        <div><label class="lbl">البطاقة الوطنية</label><input name="cin" dir="ltr" class="inp text-right"></div>
        <div><label class="lbl">الهاتف</label><input name="phone" dir="ltr" class="inp text-right" placeholder="06XXXXXXXX"></div>
        <div class="col-span-2"><label class="lbl">تاريخ الازدياد</label><input name="birth_info" type="date" class="inp"></div>
        <div class="col-span-2"><label class="lbl">العنوان</label><input name="address" class="inp"></div>
        <div><label class="lbl">الصفة</label><select name="title" class="inp"><option>منخرط</option><option>عضو المكتب المسير</option><option>عضو نشيط</option><option>عضو شرفي</option></select></div>
        <div><label class="lbl">المنصب في المكتب المسير</label><select name="board_position" class="inp"><option value="">—</option>${POSITIONS.map((p) => `<option>${p}</option>`).join('')}</select></div>
        <div><label class="lbl">واجب الانخراط (د.م)</label><input name="fee" type="number" min="0" class="inp"></div>
        <div><label class="lbl">تاريخ الانخراط</label><input name="join_date" type="date" class="inp"></div>
        <div><label class="lbl">تاريخ الأداء</label><input name="paid_at" type="date" class="inp"></div>
        <div><label class="lbl">الأداء</label><select name="paid" class="inp"><option value="true">مؤدى</option><option value="false">غير مؤدى</option></select></div>
        <div class="col-span-2"><label class="lbl">الصورة الشخصية (اختياري، لتغييرها)</label><input name="photo" type="file" accept="image/*" class="text-xs w-full"></div></div>
      <p class="text-[11px] text-slate-500 mt-2"><i class="fa-solid fa-circle-info"></i> عند الحفظ لمنخرط مؤدٍّ تُنشأ البطاقة والوصل من جديد بالبيانات المحدثة.</p>
      <button id="save" class="btn btn-add w-full mt-3">حفظ</button>`);
    const g = (k) => f.querySelector(`[name=${k}]`);
    FIELDS.forEach((k) => { const x = g(k); if (x) x.value = String(m[k] ?? ''); });
    g('paid').value = String(!!m.paid);
    g('phone').onblur = () => (g('phone').value = normalizePhone(g('phone').value));
    f.querySelector('#save').onclick = async () => {
      const r = {}; FIELDS.forEach((k) => (r[k] = g(k).value.trim() || null));
      r.phone = r.phone ? normalizePhone(r.phone) : null; r.paid = r.paid === 'true'; r.fee = Number(r.fee || 0);
      r.paid_at = r.paid ? r.paid_at : null;
      r.board_order = r.board_position ? POSITIONS.indexOf(r.board_position) + 1 : 99;
      if (r.board_position) r.title = 'عضو المكتب المسير';
      if (!r.full_name) return toast('الاسم مطلوب', 'err');
      const btn = f.querySelector('#save'); busy(btn, true, 'جارٍ الحفظ...');
      try {
        const file = g('photo').files[0]; if (file) r.photo_url = await upload(file, 'photos');
        let savedId = id;
        if (id) { const { error } = await sb.from('members').update(r).eq('id', id); if (error) throw error; }
        else { const { data, error } = await sb.from('members').insert({ ...r, status: 'approved' }).select('id').single(); if (error) throw error; savedId = data.id; }
        close(); toast('تم الحفظ'); await reload();
        if (r.paid) { await regenerate(savedId); await reload(); }
      } catch (e) { fail(e); busy(btn, false); }
    };
  }

  q('#mbody').onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.parentElement.dataset.id, m = store.members.find((x) => x.id === id);
    if (!m) return toast('تعذر العثور على المنخرط، حدّث الصفحة', 'err');
    const act = b.dataset.act;
    if (act === 'receipt') return showReceipt(m);
    if (act === 'card') return showCard(m);
    if (act === 'account') return accountModal(m);
    if (act === 'renew') {
      if (!confirm(`تجديد عضوية ${m.full_name} ابتداءً من اليوم (${m.fee} د.م)؟`)) return;
      const { error } = await sb.from('members').update({ paid_at: new Date().toLocaleDateString('sv-SE') }).eq('id', id); if (error) return fail(error);
      await reload(); await regenerate(id); return reload();
    }
    if (act === 'edit') return openEditor(id);
    if (act === 'pay') {
      const { error } = await sb.from('members').update({ paid: !m.paid }).eq('id', id); if (error) return fail(error);
      await reload(); if (!m.paid) { await regenerate(id); await reload(); } return;
    }
    if (act === 'del' && confirm('حذف هذا المنخرط نهائياً؟')) { const { error } = await sb.from('members').delete().eq('id', id); return error ? fail(error) : reload(); }
  };
  q('#addBtn')?.addEventListener('click', () => openEditor());
  ['#q', '#fPaid', '#fTitle', '#sort'].forEach((s) => (q(s).oninput = render));

  const spec = () => {
    const L = filtered();
    const total = L.filter((m) => m.paid).reduce((s, m) => s + Number(m.fee || 0), 0);
    return {
      title: 'لائحة المنخرطين', sheet: 'المنخرطون', filename: 'members-' + new Date().toISOString().slice(0, 10),
      rows: L, footer: `مجموع واجبات الانخراط المؤداة: ${total} د.م`,
      columns: [
        { h: 'الرقم', v: (m) => code(m) }, { h: 'الاسم', v: (m) => m.full_name }, { h: 'البطاقة الوطنية', v: (m) => m.cin },
        { h: 'الهاتف', v: (m) => m.phone }, { h: 'الصفة', v: (m) => m.title }, { h: 'العنوان', v: (m) => m.address, pdf: false },
        { h: 'تاريخ التسجيل', v: (m) => dateOnly(m.join_date || m.created_at) },
        { h: 'الأداء', v: (m) => (m.paid ? 'مؤدى' : 'غير مؤدى') }, { h: 'تاريخ الأداء', v: (m) => dateOnly(m.paid_at) },
        { h: 'الواجب (د.م)', v: (m) => Number(m.fee) }
      ]
    };
  };
  const runExport = (btn, fn) => async () => {
    busy(btn, true, 'جارٍ التحضير...');
    try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); }
    finally { busy(btn, false); }
  };
  q('#xlsxBtn').onclick = runExport(q('#xlsxBtn'), exportXlsx);
  q('#pdfBtn').onclick = runExport(q('#pdfBtn'), exportPdf);
  q('#printBtn').onclick = () => {
    document.getElementById('printArea').innerHTML = `<div dir="rtl"><h2 style="text-align:center;font-weight:900">لائحة المنخرطين</h2><table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:10px"><tr>${['#', 'الاسم', 'CIN', 'الهاتف', 'الصفة', 'تاريخ التسجيل', 'الأداء', 'تاريخ الأداء'].map((h) => `<th style="border:1px solid #999;padding:4px;background:#eee">${h}</th>`).join('')}</tr>${filtered().map((m) => `<tr>${[code(m), m.full_name, m.cin, m.phone, m.title, dateOnly(m.created_at), m.paid ? 'مؤدى' : 'غير مؤدى', dateOnly(m.paid_at)].map((c) => `<td style="border:1px solid #999;padding:4px">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    print();
  };
  return { show: reload };
}