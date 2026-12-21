import { sb } from '../supabase.js';
import { esc, toast, fmtDate, fmtDateTime, upload, normalizePhone, dateOnly, busy, waNum, attachLink } from '../ui.js';
import { store, loadMembers, loadPayments, pending, code, expiryOf, isExpired } from './store.js';
import { mountYearBar, getYears, registerYears, yearsLabel } from './years.js';
import { memberScope, addYear, countExpired, activeMembersNow } from './scope.js';
import { POSITIONS } from './permissions.js';
import { modal } from './modal.js';
import { accountModal } from './account.js';
import { showReceipt, showCard, regenerate } from './documents.js';
import { exportXlsx, exportPdf } from './export.js';

const FIELDS = ['full_name', 'cin', 'phone', 'birth_info', 'title', 'address', 'join_date', 'fee', 'paid', 'paid_at', 'expires_at', 'board_position', 'pay_method', 'transfer_to', 'transfer_how', 'transfer_date', 'transfer_details'];

const PAY_LABEL = { cash: 'نقداً', bank: 'تحويل بنكي', member: 'تحويل إلى عضو' };
const TRANSFER_HOW = ['تطبيق بنكي (إلى حسابه الشخصي)', 'وكالة تحويل (Wafacash / Cash Plus / …)', 'تحويل عبر الهاتف (Orange Money / M-Wallet / …)', 'أخرى'];
const isPdf = (u) => /\.pdf($|\?)/i.test(u || '');
const dt = (v) => (!v ? '' : /^\d{4}-\d{2}-\d{2}/.test(v) ? fmtDate(v.slice(0, 10)) : esc(v));

export function mount(el, ctx) {
  el.innerHTML = `
  <div class="space-y-5">
    <div id="kpis" class="grid grid-cols-2 lg:grid-cols-5 gap-3"></div>
    <div id="pendingBox" class="hidden space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="font-black text-tyadDark text-sm sm:text-base"><i class="fa-solid fa-inbox text-tyadOrange"></i> طلبات الانخراط الجديدة <span id="pendingCnt" class="bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full mr-1"></span></h3>
      </div>
      <div id="pendingList" class="grid gap-3 md:grid-cols-2"></div>
    </div>
    <div class="card space-y-3">
      <div id="yearBar" class="w-full"></div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
        ${ctx.can('members.edit') ? '<button id="addBtn" class="btn btn-add"><i class="fa-solid fa-plus"></i> إضافة منخرط</button>' : '<span></span>'}
        <div class="flex flex-wrap gap-2">
          <button id="xlsxBtn" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button>
          <button id="pdfBtn" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button>
          <button id="printBtn" class="btn btn-print"><i class="fa-solid fa-print"></i> طباعة</button>
        </div>
      </div>
      <div class="grid sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
        <input id="q" class="inp sm:col-span-2" placeholder="بحث بالاسم، البطاقة الوطنية، الهاتف...">
        <select id="fPaid" class="inp"><option value="">كل الحالات</option><option value="1">مؤدى</option><option value="0">غير مؤدى أو منتهي</option><option value="p">في انتظار الأداء</option><option value="x">إنخراط منتهي</option></select>
        <select id="sort" class="inp"><option value="desc">الأحدث أداءً أولاً</option><option value="asc">الأقدم أداءً أولاً</option></select>
        <select id="fTitle" class="inp sm:col-span-2"><option value="">كل الصفات</option><option>منخرط</option><option>عضو</option><option>عضو شرفي</option></select></div></div>
    <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden"><div class="overflow-x-auto">
      <table class="w-full text-right text-xs sm:text-sm"><thead class="bg-slate-50 text-slate-600 border-b"><tr>
        <th class="py-3 px-3">المنخرط</th><th class="py-3 px-3 hidden md:table-cell">الصفة</th><th class="py-3 px-3">الأداء وتاريخه</th><th class="py-3 px-2 w-10"><span class="sr-only">إجراءات</span></th></tr></thead>
      <tbody id="mbody" class="divide-y divide-slate-100"></tbody></table></div>
      <p id="empty" class="hidden py-12 text-center text-slate-400 font-bold">لا توجد نتائج</p></div>
  </div>`;
  const q = (s) => el.querySelector(s);
  const canApprove = ctx.can('requests.approve') || ctx.can('payments.mark');

  const yearBar = mountYearBar(q('#yearBar'), () => render());
  // members relevant to the selected year(s), with their state in that period: paid / expired / pending
  let scoped = [], info = new Map(), periodIncome = 0;
  const computeScoped = () => {
    const all = memberScope(store.members, store.payments, getYears());
    scoped = all.filter((r) => !r.superseded);   // old expired rows of someone who is active now are not listed (same CIN)
    periodIncome = all.reduce((s, r) => s + r.amount, 0);   // …but their payments were real income
    info = new Map(scoped.map((r) => [r.m.id, r]));
  };

  function filtered() {
    const t = q('#q').value.trim().toLowerCase(), p = q('#fPaid').value, ti = q('#fTitle').value, dir = q('#sort').value === 'asc' ? 1 : -1;
    const rank = { paid: 0, expired: 1, pending: 2 };
    const payDate = (r) => (r.status === 'paid' ? r.pay.paid_at : r.status === 'expired' ? expiryOf(r.m) : r.m.created_at) || '';
    return scoped
      .filter((r) => (!t || [r.m.full_name, r.m.cin, r.m.phone].join(' ').toLowerCase().includes(t))
        && (p === '' || (p === '1' ? r.status === 'paid' : p === '0' ? (r.status !== 'paid' || r.expiredNow) : p === 'x' ? r.expiredNow : r.status === 'pending'))
        && (!ti || r.m.title === ti))
      .sort((a, b) => rank[a.status] - rank[b.status] || (payDate(a) < payDate(b) ? -1 : payDate(a) > payDate(b) ? 1 : (a.m.member_no || 0) - (b.m.member_no || 0)) * (a.status === 'pending' ? -1 : dir))
      .map((r) => r.m);
  }

  function render() {
    computeScoped();
    const cnt = (st) => scoped.filter((r) => r.status === st).length, pend = pending();
    const K = [['إجمالي الإنخراطات', scoped.length, 'fa-users', 'text-tyadDark', 'bg-blue-50 text-tyadBlue'], ['إنخراط نشيط', activeMembersNow(store.members), 'fa-circle-check', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['في انتظار الأداء', cnt('pending') + pend.length, 'fa-hourglass-half', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'], ['إنخراط منتهي', countExpired(scoped), 'fa-user-xmark', 'text-red-600', 'bg-red-50 text-red-600'],
      ['مداخيل الإنخراط', periodIncome + ' د.م', 'fa-coins', 'text-tyadBlue', 'bg-indigo-50 text-indigo-600']];
    q('#kpis').innerHTML = K.map((k) => `<div class="card !p-4 flex items-center justify-between"><div><p class="text-xs text-slate-500 font-bold">${k[0]}</p><p class="text-2xl font-black ${k[3]} mt-1">${k[1]}</p></div><div class="w-11 h-11 rounded-xl ${k[4]} flex items-center justify-center text-lg"><i class="fa-solid ${k[2]}"></i></div></div>`).join('');

    const showPend = canApprove && pend.length > 0;
    q('#pendingBox').classList.toggle('hidden', !showPend);
    if (showPend) {
      q('#pendingCnt').textContent = pend.length;
      q('#pendingList').innerHTML = pend.map((m) => `<div class="card space-y-3 border-orange-200" data-req-id="${m.id}">
        <div class="flex gap-3"><div class="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 text-slate-300 text-xl">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : '<i class="fa-solid fa-user"></i>'}</div>
          <div class="min-w-0"><p class="font-extrabold text-tyadDark">${esc(m.full_name)}</p><p class="text-xs text-slate-500" dir="ltr">${esc(m.cin)} • ${esc(m.phone)}</p>
          <p class="text-xs mt-0.5">${m.pay_method === 'member' ? '<i class="fa-solid fa-hand-holding-dollar text-tyadOrange"></i> تحويل إلى عضو' : m.pay_method === 'bank' ? '<i class="fa-solid fa-building-columns text-tyadBlue"></i> تحويل بنكي' : '<i class="fa-solid fa-money-bill-wave text-tyadGreen"></i> نقداً'} ${m.receipt_url ? (/\.pdf($|\?)/i.test(m.receipt_url) ? `<a href="${esc(m.receipt_url)}" target="_blank" rel="noopener" class="text-tyadBlue underline mr-2">عرض الإثبات (PDF)</a>` : `<a href="#" data-zoom="${esc(m.receipt_url)}" class="text-tyadBlue underline mr-2">${m.pay_method === 'member' ? 'عرض إثبات التحويل' : 'عرض الوصل'}</a>`) : ''}</p>
          ${m.pay_method === 'member' ? `<div class="text-[11px] text-slate-600 bg-orange-50 rounded-lg px-2 py-1.5 mt-1 space-y-0.5"><p><b>المستلم:</b> ${esc(m.transfer_to)}</p><p><b>الطريقة:</b> ${esc(m.transfer_how)} • ${fmtDate(m.transfer_date)}</p>${m.transfer_details ? `<p><b>تفاصيل:</b> ${esc(m.transfer_details)}</p>` : ''}</div>` : ''}
          <p class="text-[10px] text-slate-400">${fmtDateTime(m.created_at)}</p></div></div>
        <div class="flex gap-2">
          <button data-s="approved" data-paid="1" class="btn flex-1 bg-tyadGreen hover:bg-green-700 text-white text-xs">قبول + مؤدى</button>
          <button data-s="approved" data-paid="0" class="btn flex-1 bg-tyadBlue hover:bg-tyadDark text-white text-xs">قبول</button>
          <button data-s="rejected" data-paid="0" class="btn bg-red-50 hover:bg-red-100 text-red-600 text-xs">رفض</button>
        </div></div>`).join('');
    }

    const L = filtered(); q('#empty').classList.toggle('hidden', !!L.length);
    const yearOf = (m) => { const r = info.get(m.id); return r.status === 'paid' ? r.pay.paid_at.slice(0, 4) : r.status === 'expired' ? 'x' : ''; };
    const head = (m, i) => {
      const y = yearOf(m); if (i && yearOf(L[i - 1]) === y) return '';
      return `<tr class="bg-blue-50"><td colspan="4" class="py-2 px-3 font-black text-tyadDark">${y === 'x' ? 'إنخراط منتهي' : y ? 'عضوية سنة ' + y : 'في انتظار الأداء'} (${L.filter((x) => yearOf(x) === y).length})</td></tr>`;
    };
    q('#mbody').innerHTML = L.map((m, i) => `${head(m, i)}<tr data-row="${m.id}" class="hover:bg-slate-50 cursor-pointer">
      <td class="py-2.5 px-3"><div class="flex items-center gap-2.5"><div class="w-10 h-10 rounded-full bg-blue-50 border overflow-hidden flex items-center justify-center font-black text-tyadBlue shrink-0">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc(m.full_name[0])}</div>
        <div><p class="font-extrabold text-tyadDark">${esc(m.full_name)}</p><p class="text-[10px] text-slate-400 font-mono">${code(m)}</p>${m.phone ? `<p class="text-xs text-slate-500 text-right" dir="ltr">${esc(m.phone)}</p>` : ''}</div></div></td>
      <td class="py-2.5 px-3 hidden md:table-cell"><span class="bg-green-100 text-tyadGreen text-[10px] font-extrabold px-2 py-0.5 rounded-md">${esc(m.title)}</span>${m.board_position ? `<p class="text-[11px] font-bold text-tyadBlue mt-0.5"><i class="fa-solid fa-star"></i> ${esc(m.board_position)}</p>` : ''}</td>
      <td class="py-2.5 px-3">${(() => { const r = info.get(m.id);
        if (r.status === 'expired') return `<span class="bg-red-100 text-red-600 text-[11px] font-extrabold px-2.5 py-1 rounded-lg">منتهية</span><p class="text-[10px] text-slate-500 mt-1">${fmtDate(expiryOf(m))}</p>`;
        if (r.status === 'paid' && r.expiredNow) return `<span class="bg-red-100 text-red-600 text-[11px] font-extrabold px-2.5 py-1 rounded-lg">منتهية</span><p class="text-[10px] text-slate-500 mt-1">دفع: ${fmtDate(r.pay.paid_at)}</p><p class="text-[10px] text-slate-400">انتهت ${fmtDate(expiryOf(m))}</p>`;
        if (r.status === 'paid') return `<span class="bg-green-100 text-tyadGreen text-[11px] font-extrabold px-2.5 py-1 rounded-lg">مؤدى</span><p class="text-[10px] text-slate-500 mt-1">${fmtDate(r.pay.paid_at)}</p><p class="text-[10px] text-slate-400">إلى ${fmtDate((r.pay.paid_at === m.paid_at && m.expires_at) || r.pay.expires_at || addYear(r.pay.paid_at))}</p>`;
        return '<span class="bg-orange-100 text-tyadOrange text-[11px] font-extrabold px-2.5 py-1 rounded-lg">غير مؤدى</span>'; })()}</td>
      <td class="py-2.5 px-2 text-center"><button data-menu="${m.id}" aria-label="إجراءات" title="إجراءات" class="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100"><i class="fa-solid fa-ellipsis-vertical"></i></button></td></tr>`).join('');
  }
  async function reload() {
    await Promise.all([loadMembers(), loadPayments()]);
    registerYears([...store.members.flatMap((m) => [m.join_date, m.created_at]), ...store.payments.map((p) => p.paid_at)]);
    yearBar.refresh(); render(); ctx.refreshBadges();
  }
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

  function openEditor(id, after) {
    const m = store.members.find((x) => x.id === id) || { pay_method: 'cash', title: 'منخرط', fee: 50, paid: true, join_date: new Date().toISOString().slice(0, 10), address: 'دوار تسيرة، جماعة كماسة' };
     const { el: f, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${id ? 'تعديل بيانات المنخرط' : 'إضافة منخرط'}</h3>
      <div class="grid grid-cols-2 gap-3">
        <div class="col-span-2"><label class="lbl">الاسم الكامل *</label><input name="full_name" class="inp"></div>
        <div><label class="lbl">البطاقة الوطنية</label><input name="cin" dir="ltr" class="inp text-right"></div>
        <div><label class="lbl">الهاتف</label><input name="phone" dir="ltr" class="inp text-right" placeholder="06XXXXXXXX"></div>
        <div class="col-span-2"><label class="lbl">تاريخ الازدياد</label><input name="birth_info" type="date" class="inp"></div>
        <div class="col-span-2"><label class="lbl">العنوان</label><input name="address" class="inp"></div>
        <div><label class="lbl">تاريخ الانخراط</label><input name="join_date" type="date" class="inp"></div>
        <div><label class="lbl">تاريخ الأداء</label><input name="paid_at" type="date" class="inp"></div>
        <div class="col-span-2"><label class="lbl">تاريخ انتهاء الانخراط <span class="text-slate-400 font-normal">(تلقائي: +سنة)</span></label><input name="expires_at" type="date" class="inp"></div>
        <div class="col-span-2 grid grid-cols-3 gap-3">
          <div><label class="lbl">واجب الانخراط</label><input name="fee" type="number" min="0" class="inp"></div>
          <div><label class="lbl">الأداء</label><select name="paid" class="inp"><option value="true">مؤدى</option><option value="false">غير مؤدى</option></select></div>
          <div><label class="lbl">الصفة</label><select name="title" class="inp"><option>منخرط</option><option>عضو</option><option>عضو شرفي</option></select></div>
        </div>
        <div class="col-span-2"><label class="lbl">المنصب في المكتب المسير</label><select name="board_position" class="inp"><option value="">—</option>${POSITIONS.map((p) => `<option>${p}</option>`).join('')}</select></div>
        <div class="col-span-2 border-t border-slate-100 pt-3"><label class="lbl">طريقة الأداء</label><select name="pay_method" class="inp"><option value="cash">نقداً</option><option value="bank">تحويل بنكي</option><option value="member">تحويل إلى عضو</option></select></div>
        <div id="tBox" class="col-span-2 grid grid-cols-2 gap-3 bg-orange-50/60 rounded-xl p-3">
          <div class="col-span-2"><label class="lbl">المستلم (العضو)</label><input name="transfer_to" class="inp"></div>
          <div><label class="lbl">كيف تم التحويل؟</label><select name="transfer_how" class="inp"><option value="">—</option>${TRANSFER_HOW.map((h) => `<option>${h}</option>`).join('')}</select></div>
          <div><label class="lbl">تاريخ التحويل</label><input name="transfer_date" type="date" class="inp"></div>
          <div class="col-span-2"><label class="lbl">تفاصيل التحويل</label><input name="transfer_details" class="inp"></div></div>
        <div class="col-span-2"><label class="lbl">وصل / إثبات الأداء (اختياري، لتغييره)</label><input name="receipt" type="file" accept="image/*,application/pdf" class="text-xs w-full">${m.receipt_url ? `<p class="mt-1">${attachLink(m.receipt_url, 'الإثبات الحالي')}</p>` : ''}</div>
        <div class="col-span-2"><label class="lbl">الصورة الشخصية (اختياري، لتغييرها)</label><input name="photo" type="file" accept="image/*" class="text-xs w-full"></div></div>
      <p class="text-[11px] text-slate-500 mt-2"><i class="fa-solid fa-circle-info"></i> عند الحفظ لمنخرط مؤدٍّ تُنشأ البطاقة والوصل من جديد بالبيانات المحدثة.</p>
      <button id="save" class="btn btn-add w-full mt-3">حفظ</button>`);

    const g = (k) => f.querySelector(`[name=${k}]`);
    FIELDS.forEach((k) => { const x = g(k); if (x) x.value = String(m[k] ?? ''); });
    g('paid').value = String(!!m.paid);
    // a legacy value outside the list must still show, so add it as an option
    const how = g('transfer_how'); if (m.transfer_how && ![...how.options].some((o) => o.value === m.transfer_how)) how.add(new Option(m.transfer_how, m.transfer_how)); how.value = m.transfer_how || '';
    g('pay_method').value = m.pay_method || 'cash';
    const syncT = () => f.querySelector('#tBox').classList.toggle('hidden', g('pay_method').value !== 'member');
    g('pay_method').onchange = syncT; syncT();
    g('phone').onblur = () => (g('phone').value = normalizePhone(g('phone').value));
    // expiry follows the payment date (+1 year) until staff type a different date by hand
    const autoExpiry = () => { g('expires_at').value = g('paid').value === 'true' && g('paid_at').value ? addYear(g('paid_at').value) : ''; };
    g('paid_at').onchange = autoExpiry;
    g('paid').onchange = autoExpiry;
    f.querySelector('#save').onclick = async () => {
      const r = {}; FIELDS.forEach((k) => (r[k] = g(k).value.trim() || null));
      r.pay_method = r.pay_method || 'cash';
      r.phone = r.phone ? normalizePhone(r.phone) : null; r.paid = r.paid === 'true'; r.fee = Number(r.fee || 0);
      r.paid_at = r.paid ? r.paid_at : null;
      r.expires_at = r.paid ? r.expires_at : null;   // blank → the database fills paid_at + 1 year
      r.board_order = r.board_position ? POSITIONS.indexOf(r.board_position) + 1 : 99;
      if (r.board_position) r.title = 'عضو';
      if (!r.full_name) return toast('الاسم مطلوب', 'err');
      const btn = f.querySelector('#save'); busy(btn, true, 'جارٍ الحفظ...');
      try {
        const file = g('photo').files[0]; if (file) r.photo_url = await upload(file, 'photos');
        const rc = g('receipt').files[0]; if (rc) r.receipt_url = await upload(rc, 'receipts');
        let savedId = id;
        if (id) { const { error } = await sb.from('members').update(r).eq('id', id); if (error) throw error; }
        else { const { data, error } = await sb.from('members').insert({ ...r, status: 'approved' }).select('id').single(); if (error) throw error; savedId = data.id; }
        close(); toast('تم الحفظ'); await reload();
        if (r.paid) { await regenerate(savedId); await reload(); }
        if (after) after();
      } catch (e) { fail(e); busy(btn, false); }
    };
  }

  // ---------- actions: one action runner, used by the three-dot menu and the details modal ----------
  async function runAct(act, id) {
    const m = store.members.find((x) => x.id === id);
    if (!m) return toast('تعذر العثور على المنخرط، حدّث الصفحة', 'err');
    if (act === 'view') return openDetails(id);
    if (act === 'receipt') return showReceipt(m);
    if (act === 'card') return showCard(m);
    if (act === 'account') return accountModal(m);
    if (act === 'edit') return openEditor(id);
    if (act === 'pay') {
      const { error } = await sb.from('members').update({ paid: !m.paid }).eq('id', id); if (error) return fail(error);
      await reload(); if (!m.paid) { await regenerate(id); await reload(); } return;
    }
    if (act === 'del' && confirm('حذف هذا المنخرط نهائياً؟')) { const { error } = await sb.from('members').delete().eq('id', id); return error ? fail(error) : reload(); }
  }

  // ---------- three-dot dropdown (floats above the table so the scroll container never clips it) ----------
  let menuEl = null;
  const closeMenu = () => { menuEl?.remove(); menuEl = null; };
  const menuItems = (m) => [
    { act: 'view', icon: 'fa-eye', label: 'عرض التفاصيل', cls: 'text-slate-700' },
    { act: 'receipt', icon: 'fa-receipt', label: 'الوصل', cls: 'text-tyadBlue', dim: !m.paid },
    { act: 'card', icon: 'fa-id-card', label: 'البطاقة', cls: 'text-tyadGreen', dim: !m.paid },
    ctx.can('payments.mark') && !isExpired(m) && { act: 'pay', icon: 'fa-coins', label: m.paid ? 'إلغاء الأداء' : 'تسجيل الأداء', cls: 'text-amber-700' },
    ctx.can('members.edit') && { act: 'edit', icon: 'fa-pen', label: 'تعديل', cls: 'text-slate-700' },
    ['president', 'site_admin'].includes(ctx.me.role) && { act: 'account', icon: 'fa-key', label: 'الحساب', cls: 'text-indigo-600' },
    ctx.can('members.delete') && { act: 'del', icon: 'fa-trash', label: 'حذف', cls: 'text-red-600', sep: true },
  ].filter(Boolean);
  function openMenu(btn, id) {
    closeMenu();
    const m = store.members.find((x) => x.id === id); if (!m) return;
    menuEl = document.createElement('div'); menuEl._id = id;
    menuEl.className = 'fixed z-[60] bg-white rounded-xl shadow-2xl border border-slate-200 py-1 min-w-[10.5rem] text-sm';
    menuEl.innerHTML = menuItems(m).map((i) => `<button data-act="${i.act}" class="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-right font-bold hover:bg-slate-50 ${i.cls} ${i.dim ? 'opacity-50' : ''} ${i.sep ? 'border-t border-slate-100' : ''}"><i class="fa-solid ${i.icon} w-4 text-center"></i>${i.label}</button>`).join('');
    document.body.append(menuEl);
    const r = btn.getBoundingClientRect(), w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    menuEl.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    menuEl.style.top = (r.bottom + h + 8 > innerHeight && r.top - h - 4 > 8 ? r.top - h - 4 : r.bottom + 4) + 'px';
    menuEl.onclick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; closeMenu(); runAct(b.dataset.act, id); };
  }
  document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target) && !e.target.closest('[data-menu]')) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  addEventListener('resize', closeMenu);
  addEventListener('scroll', closeMenu, true);

  q('#mbody').onclick = (e) => {
    const mb = e.target.closest('[data-menu]');
    if (mb) { const id = mb.dataset.menu; return menuEl?._id === id ? closeMenu() : openMenu(mb, id); }
    const row = e.target.closest('tr[data-row]'); if (row) { closeMenu(); openDetails(row.dataset.row); }
  };

  // ---------- details modal: everything stored for the member, with an edit button ----------
  function openDetails(id) {
    const m = store.members.find((x) => x.id === id); if (!m) return;
    const pays = store.payments.filter((p) => p.member_id === id).sort((a, b) => (a.paid_at < b.paid_at ? 1 : -1));
    const state = !m.paid ? ['غير مؤدى', 'bg-orange-100 text-tyadOrange'] : isExpired(m) ? ['منتهية', 'bg-red-100 text-red-600'] : ['مؤدى', 'bg-green-100 text-tyadGreen'];
    const none = '<span class="text-slate-300">—</span>';
    const F = (label, val, cls = '') => `<div class="${cls}"><p class="text-[11px] font-bold text-slate-400">${label}</p><div class="text-sm font-bold text-tyadDark break-words">${val || none}</div></div>`;
    const S = (title, icon, body) => `<div class="rounded-xl border border-slate-200 p-3"><h4 class="text-xs font-black text-tyadBlue mb-2.5"><i class="fa-solid ${icon}"></i> ${title}</h4><div class="grid grid-cols-2 gap-x-3 gap-y-3">${body}</div></div>`;
    const phone = m.phone ? `<span dir="ltr" class="inline-block">${esc(m.phone)}</span> <a href="tel:${esc(m.phone)}" class="text-tyadBlue mx-1" title="اتصال"><i class="fa-solid fa-phone"></i></a><a href="https://wa.me/${waNum(m.phone)}" target="_blank" rel="noopener" class="text-tyadGreen" title="واتساب"><i class="fa-brands fa-whatsapp"></i></a>` : '';
    const proof = m.receipt_url ? (isPdf(m.receipt_url) ? attachLink(m.receipt_url, 'عرض الإثبات (PDF)') : `<img src="${esc(m.receipt_url)}" data-zoom="${esc(m.receipt_url)}" class="max-h-48 rounded-lg border border-slate-200 cursor-zoom-in" alt="">`) : '';
    const proofLbl = m.pay_method === 'member' ? 'إثبات التحويل' : m.pay_method === 'bank' ? 'وصل التحويل البنكي' : 'وصل الأداء';
    const history = pays.length ? `<div class="space-y-1">${pays.map((p) => `<div class="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-2.5 py-1.5"><span>${fmtDate(p.paid_at)} <span class="text-slate-400">← ${fmtDate(p.expires_at || addYear(p.paid_at))}</span></span><b class="text-tyadGreen">${Number(p.amount || 0)} د.م</b></div>`).join('')}</div>` : none;

    const { el, close } = modal(`
      <div class="flex items-center gap-3 mb-4 pl-8">
        <div class="w-16 h-16 rounded-2xl bg-blue-50 border overflow-hidden flex items-center justify-center font-black text-2xl text-tyadBlue shrink-0 ${m.photo_url ? 'cursor-zoom-in' : ''}" ${m.photo_url ? `data-zoom="${esc(m.photo_url)}"` : ''}>${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc(m.full_name[0])}</div>
        <div class="min-w-0"><h3 class="font-black text-tyadDark text-lg break-words">${esc(m.full_name)}</h3>
          <p class="text-xs text-slate-400 font-mono">${code(m)}</p>
          <div class="flex flex-wrap gap-1.5 mt-1"><span class="${state[1]} text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg">${state[0]}</span><span class="bg-slate-100 text-slate-600 text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg">${esc(m.title)}</span>${m.board_position ? `<span class="bg-blue-50 text-tyadBlue text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg"><i class="fa-solid fa-star"></i> ${esc(m.board_position)}</span>` : ''}</div></div></div>
      <div class="space-y-3">
        ${S('البيانات الشخصية', 'fa-user', F('البطاقة الوطنية', m.cin ? `<span dir="ltr" class="inline-block font-mono">${esc(m.cin)}</span>` : '') + F('الهاتف', phone) + F('تاريخ الازدياد', dt(m.birth_info)) + F('المهنة', esc(m.job)) + F('العنوان', esc(m.address), 'col-span-2'))}
        ${S('العضوية', 'fa-id-badge', F('الصفة', esc(m.title)) + F('المنصب في المكتب', esc(m.board_position)) + F('تاريخ الانخراط', dt(m.join_date)) + F('تاريخ تقديم الطلب', fmtDateTime(m.created_at)))}
        ${S('الأداء', 'fa-coins', F('الحالة', `<span class="${state[1]} text-[11px] font-extrabold px-2 py-0.5 rounded-md">${state[0]}</span>`) + F('واجب الانخراط', m.fee != null ? Number(m.fee) + ' د.م' : '') + F('تاريخ الأداء', dt(m.paid_at)) + F('تاريخ الانتهاء', m.paid ? fmtDate(expiryOf(m)) : '') + F('مجموع ما أدّاه', Number(m.fees_total || 0) ? Number(m.fees_total) + ' د.م' : '') + (pays.length ? `<div class="col-span-2"><p class="text-[11px] font-bold text-slate-400 mb-1">سجل الأداءات</p>${history}</div>` : ''))}
        ${S('طريقة الأداء والإثبات', 'fa-receipt', F('الطريقة', esc(PAY_LABEL[m.pay_method] || m.pay_method)) + F(proofLbl, proof) + (m.pay_method === 'member' ? F('المستلم', esc(m.transfer_to)) + F('كيف تم التحويل', esc(m.transfer_how)) + F('تاريخ التحويل', dt(m.transfer_date)) + F('تفاصيل', esc(m.transfer_details)) : ''))}
        ${S('الوثائق', 'fa-file-lines', `<button data-doc="receipt" class="btn bg-blue-50 text-tyadBlue ${m.paid ? '' : 'opacity-40'}"><i class="fa-solid fa-receipt"></i> الوصل</button><button data-doc="card" class="btn bg-green-50 text-tyadGreen ${m.paid ? '' : 'opacity-40'}"><i class="fa-solid fa-id-card"></i> البطاقة</button>`)}
      </div>
      <div class="flex gap-2 mt-4">${ctx.can('members.edit') ? '<button data-edit class="btn btn-add flex-1"><i class="fa-solid fa-pen"></i> تعديل</button>' : ''}<button data-close class="btn btn-secondary ${ctx.can('members.edit') ? '' : 'flex-1'}">إغلاق</button></div>`, 'max-w-xl');
    el.onclick = (e) => {
      const z = e.target.closest('[data-zoom]'); if (z) { e.preventDefault(); return modal(`<img src="${esc(z.dataset.zoom)}" class="w-full rounded-xl" alt="">`, 'max-w-2xl'); }
      const d = e.target.closest('[data-doc]'); if (d) return d.dataset.doc === 'card' ? showCard(m) : showReceipt(m);
      if (e.target.closest('[data-edit]')) { close(); openEditor(id, () => openDetails(id)); }
    };
  }

  q('#addBtn')?.addEventListener('click', () => openEditor());
  ['#q', '#fPaid', '#fTitle', '#sort'].forEach((s) => (q(s).oninput = render));

  const spec = () => {
    const L = filtered();
    const total = periodIncome, lbl = yearsLabel();
    return {
      title: 'لائحة المنخرطين — ' + lbl, sheet: 'المنخرطون', filename: 'members-' + getYears().join('-'),
      rows: L, footer: `مجموع واجبات الانخراط المؤداة (${lbl}): ${total} د.م`,
      columns: [
        { h: 'الرقم', v: (m) => code(m) }, { h: 'الاسم', v: (m) => m.full_name }, { h: 'البطاقة الوطنية', v: (m) => m.cin },
        { h: 'الهاتف', v: (m) => m.phone }, { h: 'الصفة', v: (m) => m.title }, { h: 'العنوان', v: (m) => m.address, pdf: false },
        { h: 'تاريخ التسجيل', v: (m) => dateOnly(m.join_date || m.created_at) },
        { h: 'الأداء', v: (m) => (info.get(m.id).expiredNow ? 'منتهية' : { paid: 'مؤدى', expired: 'منتهية', pending: 'غير مؤدى' }[info.get(m.id).status]) }, { h: 'تاريخ الأداء', v: (m) => dateOnly(info.get(m.id).pay?.paid_at) }, { h: 'سنة العضوية', v: (m) => (info.get(m.id).pay?.paid_at || '').slice(0, 4) },
        { h: 'الواجب (د.م)', v: (m) => info.get(m.id).amount }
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
    document.getElementById('printArea').innerHTML = `<div dir="rtl"><h2 style="text-align:center;font-weight:900">لائحة المنخرطين — ${yearsLabel()}</h2><table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:10px"><tr>${['#', 'الاسم', 'CIN', 'الهاتف', 'الصفة', 'تاريخ التسجيل', 'الأداء', 'تاريخ الأداء'].map((h) => `<th style="border:1px solid #999;padding:4px;background:#eee">${h}</th>`).join('')}</tr>${filtered().map((m) => `<tr>${[code(m), m.full_name, m.cin, m.phone, m.title, dateOnly(m.created_at), (info.get(m.id).expiredNow ? 'منتهية' : { paid: 'مؤدى', expired: 'منتهية', pending: 'غير مؤدى' }[info.get(m.id).status]), dateOnly(info.get(m.id).pay?.paid_at)].map((c) => `<td style="border:1px solid #999;padding:4px">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    print();
  };
  return { show: reload };
}