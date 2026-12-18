import { loadPayments } from './store.js';
import { sb } from '../supabase.js';
import { esc, toast, busy, fmtDate } from '../ui.js';
import { renderPages, setLandscape } from './reports.js';
import { mountYearBar, getYears, registerYears, yearsLabel } from './years.js';
import { computeScope } from './scope.js';
import { buildFullReport } from './fullreport.js';

export function mount(el) {
  el.innerHTML = `
  <div class="space-y-5">
    <div class="card flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="font-black text-tyadDark text-lg"><i class="fa-solid fa-chart-pie text-tyadBlue"></i>ملخص وإحصائيات عامة</h2>
        <p class="text-xs text-slate-500">نظرة شاملة على المنخرطين، المداخيل، المصاريف، والأنشطة — <b id="dashPeriod" class="text-tyadBlue"></b></p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button id="dashRefresh" class="btn btn-secondary"><i class="fa-solid fa-rotate"></i> تحديث</button>
        <button id="genFullPdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> التقرير العام (PDF)</button>
      </div>
    </div>

    <div id="yearBar"></div>

    <div id="dashKpis" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"></div>

    <div class="grid gap-4 lg:grid-cols-2">
      <div class="card space-y-4" id="memberVisual"></div>
      <div class="card space-y-4" id="financeVisual"></div>
    </div>

    <div class="card space-y-3" id="recentActs"></div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let snap = null;
  const yearBar = mountYearBar(q('#yearBar'), () => snap && render());

  const scope = () => computeScope(snap, getYears());
  const calc = () => scope().d;

  const bar = (label, val, max, colorClass, unit = '') => {
    const pct = max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0;
    return `<div>
      <div class="flex justify-between text-xs font-bold mb-1">
        <span class="text-slate-700">${esc(label)}</span>
        <span class="text-tyadDark">${val}${unit} (${pct}%)</span>
      </div>
      <div class="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
        <div class="h-full ${colorClass} transition-all duration-300" style="width:${pct}%"></div>
      </div>
    </div>`;
  };

  function render() {
    const sc = scope(), d = sc.d;
    q('#dashPeriod').textContent = yearsLabel();
    const cards = [
      ['الرصيد الصافي التقديري', `${d.netBalance} د.م`, 'fa-scale-balanced', d.netBalance >= 0 ? 'text-tyadGreen' : 'text-red-600', 'bg-slate-100 text-tyadDark'],
      ['مجموع المصاريف', `${d.totalExpenses} د.م`, 'fa-money-bill-transfer', 'text-red-600', 'bg-red-50 text-red-600'],
      ['التبرعات المالية المؤكدة', `${d.donationsIncome} د.م`, 'fa-hand-holding-heart', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['تبرعات عينية مؤكدة', d.confirmedInKindCount, 'fa-gift', 'text-indigo-600', 'bg-indigo-50 text-indigo-600'],
      ['تبرعات قيد الانتظار', d.pendingDonCount, 'fa-clock', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'],
      ['إجمالي الإنخراطات', d.paidCount, 'fa-users', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['إنخراط قيد الانتظار', d.unpaidCount, 'fa-hourglass-half', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'],
      ['إنخراط منتهي', d.expiredCount, 'fa-user-xmark', 'text-red-600', 'bg-red-50 text-red-600'],
      ['طلبات الانخراط الجديدة', d.pendingReqCount, 'fa-user-clock', 'text-amber-600', 'bg-amber-50 text-amber-600'],
      ['الأنشطة المسجلة', d.activitiesCount, 'fa-camera', 'text-indigo-600', 'bg-indigo-50 text-indigo-600'],
      ['أفكار غير مقروءة', d.unreadIdeas, 'fa-lightbulb', 'text-tyadOrange', 'bg-orange-50 text-orange-600'],
    ];

    q('#dashKpis').innerHTML = cards.map(([l, v, ic, tc, bc]) => `
      <div class="card !p-3.5 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] text-slate-500 font-bold truncate">${l}</p>
          <p class="text-xl font-black ${tc} mt-0.5 truncate">${v}</p>
        </div>
        <div class="w-10 h-10 rounded-xl ${bc} flex items-center justify-center shrink-0"><i class="fa-solid ${ic}"></i></div>
      </div>`).join('');

    q('#memberVisual').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm"><i class="fa-solid fa-user-check text-tyadGreen"></i> توزيع أداء المنخرطين</h3>
      <div class="space-y-3">
        ${bar('المنخرطون المؤدون', d.paidCount, d.totalMembers, 'bg-tyadGreen')}
        ${bar('منتهية العضوية', d.expiredCount, d.totalMembers, 'bg-red-500')}
        ${bar('في انتظار الأداء', d.unpaidCount, d.totalMembers, 'bg-tyadOrange')}
      </div>`;

    const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
    q('#financeVisual').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm"><i class="fa-solid fa-coins text-tyadBlue"></i> المداخيل مقابل المصاريف</h3>
      <div class="space-y-3">
        ${bar('مداخيل الانخراط', d.memberIncome, finMax, 'bg-tyadBlue', ' د.م')}
        ${bar('التبرعات المالية المؤكدة', d.donationsIncome, finMax, 'bg-tyadGreen', ' د.م')}
        ${bar('المصاريف', d.totalExpenses, finMax, 'bg-red-500', ' د.م')}
      </div>`;

    const recent = sc.activities.slice(0, 5);
    q('#recentActs').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm"><i class="fa-solid fa-camera text-indigo-600"></i> أحدث الأنشطة</h3>
      ${recent.length ? `<div class="divide-y">${recent.map((a) => `
        <div class="py-2 flex items-center justify-between gap-2 text-xs">
          <span class="font-bold text-tyadDark truncate">${esc(a.title)}</span>
          <span class="text-slate-400 shrink-0">${fmtDate(a.activity_date || a.created_at)}</span>
        </div>`).join('')}</div>` : '<p class="text-xs text-slate-400">لا توجد أنشطة مسجلة خلال هذه الفترة.</p>'}`;
  }

  async function loadAll() {
    const [m, d, e, a, i, pay] = await Promise.all([
      sb.from('members').select('*'),
      sb.from('donations').select('*'),
      sb.from('expenses').select('*'),
      sb.from('activities').select('*').order('created_at', { ascending: false }),
      sb.from('ideas').select('*'),
      loadPayments(),
    ]);
    const err = [m, d, e, a, i].find((x) => x.error)?.error;
    if (err) throw err;
    snap = { members: m.data || [], payments: pay || [], donations: d.data || [], expenses: e.data || [], activities: a.data || [], ideas: i.data || [] };
    registerYears([
      ...snap.members.flatMap((x) => [x.join_date, x.created_at]), ...snap.payments.map((p) => p.paid_at),
      ...snap.donations.map((x) => x.donated_at), ...snap.expenses.map((x) => x.spent_at),
      ...snap.activities.map((x) => x.activity_date || x.created_at), ...snap.ideas.map((x) => x.created_at)]);
    yearBar.refresh();
    render();
  }

  q('#dashRefresh').onclick = async () => {
    const btn = q('#dashRefresh'); busy(btn, true, 'جارٍ التحديث...');
    try { await loadAll(); toast('تم تحديث الإحصائيات'); }
    catch (e) { toast(e.message, 'err'); }
    finally { busy(btn, false); }
  };

  q('#genFullPdf').onclick = async () => {
    const btn = q('#genFullPdf'); busy(btn, true, 'جارٍ إنشاء PDF...');
    try {
      if (!snap) await loadAll();
      const years = getYears();
      setLandscape(true);
      let pdf;
      try {
        const pages = await buildFullReport({ snap, years });
        ({ pdf } = await renderPages(pages));
      } finally { setLandscape(false); }

      const url = URL.createObjectURL(pdf);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rapport-general-tyad-${years.join('-')}.pdf`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('تم تحميل التقرير العام');
    } catch (e) {
      console.error(e);
      toast('تعذر إنشاء التقرير: ' + (e.message || e), 'err');
    } finally {
      busy(btn, false);
    }
  };

  return {
    show: async () => {
      try { await loadAll(); }
      catch (e) { toast(e.message || 'تعذر التحميل', 'err'); }
    }
  };
}
