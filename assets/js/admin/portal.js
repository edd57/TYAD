// Member accounts: the same screens as the admin panel (tabs, year filter, cards, tables, exports), view only.
// Every number and row comes from the member_portal() database function, which already strips sensitive columns.
// There is no add / edit / delete / approve anywhere on these screens.
import { sb } from '../supabase.js';
import { $, esc, toast, fmtDate, fmtDateTime, fmtStamp, attachLink, busy } from '../ui.js';
import { mountYearBar, getYears, inYears, registerYears, yearsLabel } from './years.js';
import { computeScope, memberScope, countExpired, activeMembersNow, addYear } from './scope.js';
import { expiryOf } from './store.js';
import { exportXlsx, exportPdf } from './export.js';

let data = null;
const arr = (k) => data?.[k] || [];
async function load() {
  const { data: d, error } = await sb.rpc('member_portal');
  if (error) throw error;
  data = d;
  registerYears([
    ...arr('members').flatMap((x) => [x.join_date, x.created_at]), ...arr('payments').map((p) => p.paid_at),
    ...arr('donations').map((x) => x.donated_at), ...arr('expenses').map((x) => x.spent_at),
    ...arr('activities').map((x) => x.activity_date || x.created_at)]);
}

const n = (v) => Number(v || 0).toLocaleString('en-US');
const statCard = (k) => `<div class="card !p-4"><p class="text-xs text-slate-500 font-bold">${k[0]}</p><p class="text-2xl font-black ${k[2]} mt-1">${k[1]}</p></div>`;
const runExport = (btn, fn, spec) => async () => {
  busy(btn, true, 'جارٍ التحضير...');
  try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); } finally { busy(btn, false); }
};
const printTable = (title, heads, rows) => {
  document.getElementById('printArea').innerHTML = `<div dir="rtl"><h2 style="text-align:center;font-weight:900">${esc(title)}</h2><table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:10px"><tr>${heads.map((h) => `<th style="border:1px solid #999;padding:4px;background:#eee">${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #999;padding:4px">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  print();
};

/* ───────────────────────── dashboard ───────────────────────── */
function dashboard(el) {
  el.innerHTML = `
  <div class="space-y-5">
    <div class="card flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="font-black text-tyadDark text-lg"><i class="fa-solid fa-chart-pie text-tyadBlue"></i>ملخص وإحصائيات عامة</h2>
        <p class="text-xs text-slate-500">نظرة شاملة على المنخرطين، المداخيل، المصاريف، والأنشطة — <b id="dashPeriod" class="text-tyadBlue"></b></p>
      </div>
      <div class="flex flex-wrap gap-2"><button id="dashRefresh" class="btn btn-secondary"><i class="fa-solid fa-rotate"></i> تحديث</button></div>
      <div id="yearBar" class="w-full pt-3 border-t border-slate-100"></div>
    </div>
    <div class="grid gap-4 lg:grid-cols-3">
      <div id="dashHero" class="rounded-2xl bg-tyadDark text-white p-5 sm:p-6"></div>
      <div class="card space-y-4" id="financePanel"></div>
      <div class="card space-y-4" id="memberPanel"></div>
    </div>
    <div class="card space-y-3" id="recentActs"></div>
  </div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  const bar = (label, val, max, c) => `<div><div class="flex justify-between text-xs font-bold mb-1"><span class="text-slate-600">${esc(label)}</span><span class="text-tyadDark">${n(val)} د.م</span></div>
    <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full ${c} transition-all duration-300" style="width:${max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0}%"></div></div></div>`;
  const row = (label, value, tone = 'text-tyadDark') => `<div class="flex items-center justify-between py-2.5 text-sm"><span class="text-slate-600 font-bold">${label}</span><span class="font-black ${tone}">${value}</span></div>`;

  function render() {
    const snap = { members: arr('members'), payments: arr('payments'), donations: arr('donations'), expenses: arr('expenses'), activities: arr('activities'), ideas: [] };
    const sc = computeScope(snap, getYears()), d = sc.d;
    q('#dashPeriod').textContent = yearsLabel();
    q('#dashHero').innerHTML = `
      <p class="text-xs font-bold text-blue-200"><i class="fa-solid fa-vault"></i> الرصيد الصافي للجمعية</p>
      <p class="mt-1 text-3xl sm:text-4xl font-black ${d.treasury < 0 ? 'text-red-300' : 'text-white'}"><span dir="ltr" class="inline-block">${n(d.treasury)}</span> <span class="text-base font-bold text-blue-200">د.م</span></p>
      <div class="mt-4 pt-3 border-t border-white/15 grid grid-cols-2 gap-3 text-xs">
        <div><p class="text-blue-200 font-bold">إجمالي المداخيل</p><p class="mt-0.5 text-base font-black"><span dir="ltr" class="inline-block">${n(d.allIncome)}</span> د.م</p></div>
        <div><p class="text-blue-200 font-bold">إجمالي المصاريف</p><p class="mt-0.5 text-base font-black"><span dir="ltr" class="inline-block">${n(d.allExpenses)}</span> د.م</p></div>
      </div>`;
    const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
    q('#financePanel').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm">مالية الفترة المحددة</h3>
      <div class="space-y-3">${bar('مداخيل الانخراط', d.memberIncome, finMax, 'bg-tyadBlue')}${bar('التبرعات المالية ', d.donationsIncome, finMax, 'bg-tyadGreen')}${bar('المصاريف', d.totalExpenses, finMax, 'bg-red-500')}</div>
      <div class="divide-y divide-slate-100 border-t border-slate-100">${row('تبرعات عينية مؤكدة', d.confirmedInKindCount)}</div>`;
    q('#memberPanel').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm">المنخرطون</h3>
      <div class="rounded-xl bg-green-50 px-4 py-3 flex items-center justify-between">
        <div><p class="text-xs font-bold text-slate-600">منخرطون نشطون حالياً</p><p class="text-[11px] text-slate-400">عضويتهم سارية اليوم</p></div>
        <p class="text-3xl font-black text-tyadGreen">${d.activeNow}</p>
      </div>
      <div class="divide-y divide-slate-100">${row('إجمالي إنخراطات الفترة المحددة', d.paidCount)}${row('إنخراط منتهي', d.expiredCount, d.expiredCount ? 'text-red-600' : 'text-tyadDark')}${row('الأنشطة المسجلة', d.activitiesCount)}</div>`;
    const recent = sc.activities.slice(0, 5);
    q('#recentActs').innerHTML = `<h3 class="font-black text-tyadDark text-sm"><i class="fa-solid fa-camera text-indigo-600"></i> أحدث الأنشطة</h3>
      ${recent.length ? `<div class="divide-y">${recent.map((a) => `<div class="py-2 flex items-center justify-between gap-2 text-xs"><span class="font-bold text-tyadDark truncate">${esc(a.title)}</span><span class="text-slate-400 shrink-0">${fmtDate(a.activity_date || a.created_at)}</span></div>`).join('')}</div>` : '<p class="text-xs text-slate-400">لا توجد أنشطة مسجلة خلال هذه الفترة.</p>'}`;
  }
  const show = async () => { await load(); yearBar.refresh(); render(); };
  q('#dashRefresh').onclick = async () => { const b = q('#dashRefresh'); busy(b, true, 'جارٍ التحديث...'); try { await show(); toast('تم تحديث الإحصائيات'); } catch (e) { toast(e.message, 'err'); } finally { busy(b, false); } };
  return { show };
}

/* ───────────────────────── members (name · role · amount paid only) ───────────────────────── */
function members(el) {
  el.innerHTML = `
  <div class="space-y-5">
    <div id="kpis" class="grid grid-cols-2 lg:grid-cols-5 gap-3"></div>
    <div class="card space-y-3">
      <div id="yearBar" class="w-full"></div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100"><span></span>
        <div class="flex flex-wrap gap-2">
          <button id="xlsxBtn" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button>
          <button id="pdfBtn" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button>
          <button id="printBtn" class="btn btn-print"><i class="fa-solid fa-print"></i> طباعة</button></div></div>
      <div class="grid sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
        <input id="q" class="inp sm:col-span-2" placeholder="بحث بالاسم...">
        <select id="fTitle" class="inp"><option value="">كل الصفات</option><option>منخرط</option><option>عضو</option><option>عضو شرفي</option></select>
        <select id="sort" class="inp"><option value="desc">الأحدث أداءً أولاً</option><option value="asc">الأقدم أداءً أولاً</option></select></div></div>
    <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden"><div class="overflow-x-auto">
      <table class="w-full text-right text-xs sm:text-sm"><thead class="bg-slate-50 text-slate-600 border-b"><tr>
        <th class="py-3 px-3">المنخرط</th><th class="py-3 px-3">الصفة</th><th class="py-3 px-3">الأداء وتاريخه</th><th class="py-3 px-3">المبلغ المؤدى</th></tr></thead>
      <tbody id="mbody" class="divide-y divide-slate-100"></tbody></table></div>
      <p id="empty" class="hidden py-12 text-center text-slate-400 font-bold">لا توجد نتائج</p></div>
  </div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  let scoped = [], periodIncome = 0;

  const filtered = () => {
    const t = q('#q').value.trim().toLowerCase(), ti = q('#fTitle').value, dir = q('#sort').value === 'asc' ? 1 : -1;
    const rank = { paid: 0, expired: 1, pending: 2 };
    const payDate = (r) => (r.status === 'paid' ? r.pay.paid_at : r.status === 'expired' ? expiryOf(r.m) : r.m.created_at) || '';
    return scoped
      .filter((r) => (!t || (r.m.full_name || '').toLowerCase().includes(t)) && (!ti || r.m.title === ti))
      .sort((a, b) => rank[a.status] - rank[b.status] || (payDate(a) < payDate(b) ? -1 : payDate(a) > payDate(b) ? 1 : 0) * (a.status === 'pending' ? -1 : dir));
  };
  const statusText = (r) => (r.expiredNow || r.status === 'expired' ? 'منتهية' : r.status === 'paid' ? 'مؤدى' : 'غير مؤدى');
  const role = (m) => [m.title, m.board_position].filter(Boolean).join(' — ');

  function render() {
    const all = memberScope(arr('members'), arr('payments'), getYears());
    scoped = all.filter((r) => !r.superseded);
    periodIncome = all.reduce((s, r) => s + r.amount, 0);
    const cnt = (st) => scoped.filter((r) => r.status === st).length;
    const K = [['إجمالي المنخرطين', scoped.length, 'fa-users', 'text-tyadDark', 'bg-blue-50 text-tyadBlue'], ['إنخراط نشيط حالياً', activeMembersNow(arr('members')), 'fa-circle-check', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['في انتظار الأداء', cnt('pending'), 'fa-hourglass-half', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'], ['إنخراط منتهي', countExpired(scoped), 'fa-user-xmark', 'text-red-600', 'bg-red-50 text-red-600'],
      ['مداخيل الإنخراط', periodIncome + ' د.م', 'fa-coins', 'text-tyadBlue', 'bg-indigo-50 text-indigo-600']];
    q('#kpis').innerHTML = K.map((k) => `<div class="card !p-4 flex items-center justify-between"><div><p class="text-xs text-slate-500 font-bold">${k[0]}</p><p class="text-2xl font-black ${k[3]} mt-1">${k[1]}</p></div><div class="w-11 h-11 rounded-xl ${k[4]} flex items-center justify-center text-lg"><i class="fa-solid ${k[2]}"></i></div></div>`).join('');
    const L = filtered(); q('#empty').classList.toggle('hidden', !!L.length);
    const yearOf = (r) => (r.status === 'paid' ? r.pay.paid_at.slice(0, 4) : r.status === 'expired' ? 'x' : '');
    const head = (r, i) => {
      const y = yearOf(r); if (i && yearOf(L[i - 1]) === y) return '';
      return `<tr class="bg-blue-50"><td colspan="4" class="py-2 px-3 font-black text-tyadDark">${y === 'x' ? 'إنخراط منتهي' : y ? 'عضوية سنة ' + y : 'في انتظار الأداء'} (${L.filter((x) => yearOf(x) === y).length})</td></tr>`;
    };
    const statusCell = (r) => {
      const m = r.m;
      if (r.status === 'expired') return `<span class="bg-red-100 text-red-600 text-[11px] font-extrabold px-2.5 py-1 rounded-lg">منتهية</span><p class="text-[10px] text-slate-500 mt-1">${fmtDate(expiryOf(m))}</p>`;
      if (r.status === 'paid' && r.expiredNow) return `<span class="bg-red-100 text-red-600 text-[11px] font-extrabold px-2.5 py-1 rounded-lg">منتهية</span><p class="text-[10px] text-slate-500 mt-1">دفع: ${fmtDate(r.pay.paid_at)}</p><p class="text-[10px] text-slate-400">انتهت ${fmtDate(expiryOf(m))}</p>`;
      if (r.status === 'paid') return `<span class="bg-green-100 text-tyadGreen text-[11px] font-extrabold px-2.5 py-1 rounded-lg">مؤدى</span><p class="text-[10px] text-slate-500 mt-1">${fmtDate(r.pay.paid_at)}</p><p class="text-[10px] text-slate-400">إلى ${fmtDate((r.pay.paid_at === m.paid_at && m.expires_at) || r.pay.expires_at || addYear(r.pay.paid_at))}</p>`;
      return '<span class="bg-orange-100 text-tyadOrange text-[11px] font-extrabold px-2.5 py-1 rounded-lg">غير مؤدى</span>';
    };
    q('#mbody').innerHTML = L.map((r, i) => { const { m, amount } = r; return `${head(r, i)}<tr class="hover:bg-slate-50">
      <td class="py-2.5 px-3"><div class="flex items-center gap-2.5"><div class="w-10 h-10 rounded-full bg-blue-50 border overflow-hidden flex items-center justify-center font-black text-tyadBlue shrink-0">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc((m.full_name || '?')[0])}</div>
        <p class="font-extrabold text-tyadDark">${esc(m.full_name)}</p></div></td>
      <td class="py-2.5 px-3"><span class="bg-green-100 text-tyadGreen text-[10px] font-extrabold px-2 py-0.5 rounded-md">${esc(m.title)}</span>${m.board_position ? `<p class="text-[11px] font-bold text-tyadBlue mt-0.5"><i class="fa-solid fa-star"></i> ${esc(m.board_position)}</p>` : ''}</td>
      <td class="py-2.5 px-3">${statusCell(r)}</td>
      <td class="py-2.5 px-3 font-black ${amount ? 'text-tyadGreen' : 'text-slate-300'}">${amount ? amount + ' د.م' : '—'}</td></tr>`; }).join('');
  }
  const spec = () => ({
    title: 'لائحة المنخرطين — ' + yearsLabel(), sheet: 'المنخرطون', filename: 'members-' + getYears().join('-'),
    rows: filtered(), footer: `مجموع واجبات الانخراط المؤداة (${yearsLabel()}): ${periodIncome} د.م`,
    columns: [{ h: 'الاسم', v: (r) => r.m.full_name }, { h: 'الصفة', v: (r) => role(r.m) }, { h: 'الأداء', v: (r) => statusText(r) },
      { h: 'تاريخ الأداء', v: (r) => r.pay?.paid_at || '' }, { h: 'تاريخ الانتهاء', v: (r) => (r.status === 'pending' ? '' : (r.pay && ((r.pay.paid_at === r.m.paid_at && r.m.expires_at) || r.pay.expires_at || addYear(r.pay.paid_at))) || expiryOf(r.m)) },
      { h: 'الواجب المؤدى (د.م)', v: (r) => r.amount }],
  });
  q('#xlsxBtn').onclick = runExport(q('#xlsxBtn'), exportXlsx, spec);
  q('#pdfBtn').onclick = runExport(q('#pdfBtn'), exportPdf, spec);
  q('#printBtn').onclick = () => printTable('لائحة المنخرطين — ' + yearsLabel(), ['الاسم', 'الصفة', 'الأداء', 'تاريخ الأداء', 'الواجب المؤدى (د.م)'], filtered().map((r) => [r.m.full_name, role(r.m), statusText(r), r.pay?.paid_at || '', r.amount]));
  ['#q', '#fTitle', '#sort'].forEach((s) => (q(s).oninput = render));
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── donations ───────────────────────── */
const METHODS = { cash: 'نقداً', bank: 'تحويل بنكي', wire: 'حوالة (Wafacash / …)', cheque: 'شيك', other: 'أخرى' };
function donations(el) {
  el.innerHTML = `<div class="space-y-4">
    <div class="grid grid-cols-2 lg:grid-cols-3 gap-3" id="stats"></div>
    <div class="card flex flex-wrap items-center justify-between gap-2">
      <div id="yearBar" class="w-full pb-3 border-b border-slate-100"></div>
      <input id="s" class="inp !w-48" placeholder="بحث بالاسم / المادة">
      <div class="flex flex-wrap gap-2"><button id="xlsx" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button><button id="pdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button></div></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">التاريخ</th><th class="p-3">المتبرع</th><th class="p-3">التبرع</th><th class="p-3">المصدر</th><th class="p-3">الحالة</th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  const inFrame = () => arr('donations').filter((r) => inYears(r.donated_at));
  const visible = () => { const t = q('#s').value.trim().toLowerCase(); return inFrame().filter((r) => !t || [r.name, r.item].join(' ').toLowerCase().includes(t)); };
  const spec = () => { const L = visible(), total = L.filter((r) => r.kind === 'money').reduce((s, r) => s + Number(r.amount), 0);
    return { title: 'سجل التبرعات — ' + yearsLabel(), sheet: 'التبرعات', filename: 'donations-' + getYears().join('-'), rows: L, footer: `مجموع التبرعات المالية  (${yearsLabel()}): ${total} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.donated_at) }, { h: 'المتبرع', v: (r) => r.name }, { h: 'النوع', v: (r) => (r.kind === 'in_kind' ? 'عيني' : 'مالي') },
      { h: 'المبلغ (د.م)', v: (r) => (r.kind === 'money' ? Number(r.amount) : '') }, { h: 'التبرع العيني', v: (r) => r.item || '' }, { h: 'المصدر', v: (r) => METHODS[r.method] || r.method || '' }] }; };
  q('#xlsx').onclick = runExport(q('#xlsx'), exportXlsx, spec); q('#pdf').onclick = runExport(q('#pdf'), exportPdf, spec);
  function render() {
    const conf = inFrame(), money = conf.filter((r) => r.kind === 'money');
    q('#stats').innerHTML = [['مجموع التبرعات المالية ', money.reduce((s, r) => s + Number(r.amount), 0) + ' د.م', 'text-tyadGreen'], ['عدد التبرعات المؤكدة', conf.length, 'text-tyadBlue'], ['تبرعات عينية', conf.filter((r) => r.kind === 'in_kind').length, 'text-indigo-600']].map(statCard).join('');
    q('#body').innerHTML = visible().map((r) => `<tr>
      <td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.donated_at)}</td>
      <td class="p-3"><b class="text-tyadDark">${esc(r.name)}</b></td>
      <td class="p-3">${r.kind === 'in_kind' ? `<span class="bg-indigo-50 text-indigo-600 text-[10px] font-extrabold px-2 py-0.5 rounded-md">عيني</span><p class="font-bold">${esc(r.item)}</p>` : `<b class="text-tyadGreen">${Number(r.amount)} د.م</b>`}</td>
      <td class="p-3 text-xs">${METHODS[r.method] || esc(r.method || '—')}</td>
      <td class="p-3"><span class="text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-green-100 text-tyadGreen">مؤكد</span></td></tr>`).join('')
      || '<tr><td colspan="5" class="p-10 text-center text-slate-400 font-bold">لا توجد تبرعات خلال هذه الفترة</td></tr>';
  }
  q('#s').oninput = render;
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── expenses ───────────────────────── */
function expenses(el) {
  el.innerHTML = `<div class="space-y-4">
    <div class="grid grid-cols-2 lg:grid-cols-3 gap-3" id="stats"></div>
    <div class="card flex flex-wrap items-center justify-between gap-2"><div id="yearBar" class="w-full pb-3 border-b border-slate-100"></div><input id="s" class="inp !w-56" placeholder="بحث في سبب الصرف / المنفذ">
      <div class="flex flex-wrap gap-2"><button id="xlsx" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button><button id="pdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button></div></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">التاريخ</th><th class="p-3">المبلغ</th><th class="p-3">صُرف في</th><th class="p-3">المنفذ</th><th class="p-3">الإثبات</th><th class="p-3">التقرير</th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  const inFrame = () => arr('expenses').filter((r) => inYears(r.spent_at));
  const filtered = () => { const t = q('#s').value.trim().toLowerCase(); return inFrame().filter((r) => !t || [r.purpose, r.spent_by].join(' ').toLowerCase().includes(t)); };
  const sum = (a) => a.reduce((s, r) => s + Number(r.amount), 0);
  const report = (u) => (/^https:/.test(u || '') ? `<a class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600 inline-block" target="_blank" rel="noopener" href="${esc(u)}" title="تقرير المصروف (PDF)"><i class="fa-solid fa-file-pdf"></i></a>` : '');
  function render() {
    const now = new Date(), frame = inFrame(), month = frame.filter((r) => { const d = new Date(r.spent_at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    q('#stats').innerHTML = [['مجموع المصاريف', sum(frame) + ' د.م', 'text-tyadOrange'], ['مصاريف هذا الشهر', sum(month) + ' د.م', 'text-tyadBlue'], ['عدد العمليات', frame.length, 'text-tyadDark']].map(statCard).join('');
    q('#body').innerHTML = filtered().map((r) => `<tr><td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.spent_at)}</td><td class="p-3 font-black text-tyadOrange whitespace-nowrap">${Number(r.amount)} د.م</td>
      <td class="p-3 font-bold text-tyadDark">${esc(r.purpose)}</td><td class="p-3 text-xs font-bold text-slate-700 whitespace-nowrap">${esc(r.spent_by || '—')}</td><td class="p-3">${attachLink(r.proof)}</td><td class="p-3">${report(r.report)}</td></tr>`).join('')
      || '<tr><td colspan="6" class="p-10 text-center text-slate-400 font-bold">لا توجد مصاريف خلال هذه الفترة</td></tr>';
  }
  const spec = () => { const L = filtered();
    return { title: 'سجل المصاريف — ' + yearsLabel(), sheet: 'المصاريف', filename: 'expenses-' + getYears().join('-'), rows: L, footer: `مجموع المصاريف (${yearsLabel()}): ${sum(L)} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.spent_at) }, { h: 'المبلغ (د.م)', v: (r) => Number(r.amount) }, { h: 'صُرف في', v: (r) => r.purpose }, { h: 'المنفذ', v: (r) => r.spent_by || '' }] }; };
  q('#xlsx').onclick = runExport(q('#xlsx'), exportXlsx, spec); q('#pdf').onclick = runExport(q('#pdf'), exportPdf, spec);
  q('#s').oninput = render;
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── activities ───────────────────────── */
function community(el) {
  el.innerHTML = `<div class="space-y-4">
    <div class="card flex flex-wrap items-center justify-between gap-2"><h2 class="font-black text-tyadDark"><i class="fa-solid fa-camera"></i> الأنشطة والإنجازات</h2><div id="yearBar" class="w-full pt-3 border-t border-slate-100"></div></div>
    <div id="acts" class="grid grid-cols-1 gap-2 lg:grid-cols-2"></div></div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  function render() {
    const shown = arr('activities').filter((x) => inYears(x.activity_date || x.created_at));
    q('#acts').innerHTML = shown.map((x) => `<div class="card !p-3 flex items-center gap-3 min-w-0 overflow-hidden">${x.photo_url ? `<img src="${esc(x.photo_url)}" class="w-14 h-14 rounded-lg object-cover" alt="">` : '<div class="w-14 h-14 rounded-lg bg-slate-100"></div>'}
      <div class="flex-1 min-w-0"><p class="font-bold text-sm truncate">${esc(x.title)}</p><p class="text-[10px] text-slate-400">${fmtDate(x.activity_date || x.created_at)}${x.location ? ' • ' + esc(x.location) : ''} • <i class="fa-regular fa-images"></i> ${x.n_photos || 0}</p>
        ${x.description ? `<p class="text-xs text-slate-500 mt-0.5 line-clamp-2 break-words">${esc(x.description)}</p>` : ''}</div>
      ${/^https:/.test(x.report || '') ? `<a class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600" target="_blank" rel="noopener" href="${esc(x.report)}" title="تقرير النشاط (PDF)"><i class="fa-solid fa-file-pdf"></i></a>` : ''}</div>`).join('')
      || '<p class="text-center text-slate-400 py-8 text-sm lg:col-span-2">لا توجد أنشطة خلال هذه الفترة</p>';
  }
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── history ───────────────────────── */
const ACT = { INSERT: ['إضافة', 'bg-green-100 text-tyadGreen'], UPDATE: ['تعديل', 'bg-blue-100 text-tyadBlue'], DELETE: ['حذف', 'bg-red-100 text-red-600'] };
const ENT = { members: 'منخرط', donations: 'تبرع', activities: 'نشاط', expenses: 'مصروف' };
function audit(el) {
  el.innerHTML = `<div class="space-y-4"><div class="card flex flex-wrap gap-3 items-center"><h2 class="font-black text-tyadDark ml-auto"><i class="fa-solid fa-clock-rotate-left"></i> سجل العمليات (من فعل ماذا ومتى)</h2>
    <select id="ent" class="inp !w-auto"><option value="">كل الأنواع</option>${Object.entries(ENT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input id="who" class="inp !w-48" placeholder="بحث باسم المستخدم">
    <button id="reload" class="btn bg-slate-100 text-xs"><i class="fa-solid fa-rotate"></i></button></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">الوقت</th><th class="p-3">المستخدم</th><th class="p-3">العملية</th><th class="p-3">العنصر</th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  const render = () => { const w = q('#who').value.trim().toLowerCase(), e = q('#ent').value;
    q('#body').innerHTML = arr('history').filter((r) => (!e || r.entity === e) && (!w || (r.user_name || '').toLowerCase().includes(w))).map((r) => { const [l, c] = ACT[r.action] || [r.action, 'bg-slate-100'];
      return `<tr><td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDateTime(r.created_at)}</td><td class="p-3 font-bold text-tyadDark">${esc(r.user_name || '—')}</td>
      <td class="p-3"><span class="text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${c}">${l}</span></td><td class="p-3"><span class="text-xs text-slate-400">${ENT[r.entity] || esc(r.entity)}</span> <b>${esc(r.summary || '')}</b></td></tr>`; }).join('')
      || '<tr><td colspan="4" class="p-10 text-center text-slate-400 font-bold">لا توجد عمليات</td></tr>'; };
  q('#ent').onchange = render; q('#who').oninput = render;
  const show = async () => { await load(); render(); };
  q('#reload').onclick = () => show().catch((e) => toast(e.message, 'err'));
  return { show };
}

/* ───────────────────────── shell ───────────────────────── */
const TABS = [
  { id: 'dashboard', icon: 'fa-chart-pie', label: 'إحصائيات عامة', mount: dashboard },
  { id: 'members', icon: 'fa-users', label: 'المنخرطون', mount: members },
  { id: 'donations', icon: 'fa-hand-holding-heart', label: 'التبرعات', mount: donations },
  { id: 'expenses', icon: 'fa-money-bill-transfer', label: 'المصاريف', mount: expenses },
  { id: 'activities', icon: 'fa-bullhorn', label: 'الأنشطة', mount: community },
  { id: 'history', icon: 'fa-clock-rotate-left', label: 'سجل العمليات', mount: audit },
];

export async function mountPortal() {
  try { await load(); } catch (e) { return toast(e.message, 'err'); }
  const visible = TABS.filter((t) => data.access?.[t.id]);
  if (!visible.length) { $('panels').innerHTML = '<p class="text-center text-slate-500 py-20 font-bold">لا توجد أقسام متاحة للمنخرطين حالياً.</p>'; return; }

  $('tabs').innerHTML = visible.map((t) => `<button data-t="${t.id}" class="tabBtn"><i class="fa-solid ${t.icon}"></i> ${t.label}</button>`).join('');
  $('panels').innerHTML = visible.map((t) => `<section id="panel-${t.id}" class="hidden"></section>`).join('')
    + '<button id="chpw" class="btn bg-slate-100 text-xs mt-6"><i class="fa-solid fa-key"></i> تغيير كلمة المرور</button>';

  const mounted = {};
  async function show(id) {
    document.querySelectorAll('.tabBtn').forEach((b) => b.classList.toggle('on', b.dataset.t === id));
    visible.forEach((t) => $('panel-' + t.id).classList.toggle('hidden', t.id !== id));
    try {
      mounted[id] ??= visible.find((t) => t.id === id).mount($('panel-' + id));
      await mounted[id].show();
    } catch (e) { console.error(e); toast(e.message || 'حدث خطأ', 'err'); }
    history.replaceState(null, '', '#' + id);
  }
  $('tabs').onclick = (e) => { const b = e.target.closest('.tabBtn'); if (b) show(b.dataset.t); };
  $('chpw').onclick = async () => {
    const password = prompt('كلمة المرور الجديدة (8 أحرف على الأقل)');
    if (!password) return;
    if (password.length < 8) return toast('8 أحرف على الأقل', 'err');
    const { error: e } = await sb.auth.updateUser({ password });
    toast(e ? e.message : 'تم التغيير', e ? 'err' : undefined);
  };
  show((visible.find((t) => '#' + t.id === location.hash) || visible[0]).id);
}
