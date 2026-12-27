import { loadPayments } from './store.js';
import { sb } from '../supabase.js';
import { esc, toast, busy, fmtDate } from '../ui.js';
import { renderPages, setLandscape } from './reports.js';
import { mountYearBar, getYears, registerYears, yearsLabel, yearsFile, yearsShort } from './years.js';
import { computeScope } from './scope.js';
import { buildFullReport } from './fullreport.js';
import { offerArchive } from './archive-save.js';

export function mount(el) {
  el.innerHTML = `
    <div class="space-y-5">
      <div class="card flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-black text-tyadDark text-lg"><i class="fa-solid fa-chart-pie text-tyadBlue"></i>ملخص وإحصائيات عامة</h2>
            <p class="text-xs text-slate-500">نظرة شاملة على المنخرطين، المداخيل، المصاريف، والأنشطة</p>
          </div>
        </div>

        <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-3 border-t border-slate-100">
          <div id="yearBar" class="min-w-0 flex-1"></div>
          <div class="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button id="dashRefresh" class="btn btn-secondary"><i class="fa-solid fa-rotate"></i> تحديث</button>
            <button id="genFullPdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> التقرير العام (PDF)</button>
          </div>
        </div>
      </div>

      <div class="grid gap-4 lg:grid-cols-3">
        <div id="dashHero" class="rounded-2xl bg-tyadDark text-white p-5 sm:p-6"></div>
        <div class="card space-y-4" id="financePanel"></div>
        <div class="card space-y-4" id="memberPanel"></div>
      </div>

      <div class="card space-y-3" id="recentActs"></div>
    </div>`;

  const q = (s) => el.querySelector(s);
  let snap = null;
  const yearBar = mountYearBar(q('#yearBar'), () => snap && render());

  const scope = () => computeScope(snap, getYears());
  const calc = () => scope().d;

  const n = (v) => Number(v || 0).toLocaleString('en-US');
  const bar = (label, val, max, colorClass) => {
    const pct = max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0;
    return `<div>
      <div class="flex justify-between text-xs font-bold mb-1">
        <span class="text-slate-600">${esc(label)}</span>
        <span class="text-tyadDark">${n(val)} د.م</span>
      </div>
      <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
        <div class="h-full ${colorClass} transition-all duration-300" style="width:${pct}%"></div>
      </div>
    </div>`;
  };
  // plain label/value line: no box, no icon, so the eye stays on the numbers
  const row = (label, value, tone = 'text-tyadDark') => `
    <div class="flex items-center justify-between py-2.5 text-sm">
      <span class="text-slate-600 font-bold">${label}</span>
      <span class="font-black ${tone}">${value}</span>
    </div>`;

  function render() {
    const sc = scope(), d = sc.d;
    // q('#dashPeriod').textContent = yearsLabel();

    // 1) the one number that matters: everything the association holds today, whatever years are selected
    const sign = (v) => (v < 0 ? 'text-red-300' : 'text-white');
    q('#dashHero').innerHTML = `
      <p class="text-xs font-bold text-blue-200"><i class="fa-solid fa-vault"></i> الرصيد الصافي للجمعية</p>
      <p class="mt-1 text-3xl sm:text-4xl font-black ${d.treasury < 0 ? 'text-red-300' : 'text-white'}"><span dir="ltr" class="inline-block">${n(d.treasury)}</span> <span class="text-base font-bold text-blue-200">د.م</span></p>
      <div class="mt-4 pt-3 border-t border-white/15 grid grid-cols-2 gap-3 text-xs">
        <div><p class="text-blue-200 font-bold">إجمالي المداخيل</p><p class="mt-0.5 text-base font-black"><span dir="ltr" class="inline-block">${n(d.allIncome)}</span> د.م</p></div>
        <div><p class="text-blue-200 font-bold">إجمالي المصاريف</p><p class="mt-0.5 text-base font-black"><span dir="ltr" class="inline-block">${n(d.allExpenses)}</span> د.م</p></div>
      </div>`;

    // 2) money of the selected period
    const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
    q('#financePanel').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm">مالية الفترة المحددة</h3>
      <div class="space-y-3">
        ${bar('مداخيل الانخراط', d.memberIncome, finMax, 'bg-tyadBlue')}
        ${bar('التبرعات المالية ', d.donationsIncome, finMax, 'bg-tyadGreen')}
        ${bar('المصاريف', d.totalExpenses, finMax, 'bg-red-500')}
      </div>
      <div class="divide-y divide-slate-100 border-t border-slate-100">
        ${row('تبرعات عينية مؤكدة', d.confirmedInKindCount)}
      </div>`;

    // 3) members
    q('#memberPanel').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm">المنخرطون</h3>
      <div class="rounded-xl bg-green-50 px-4 py-3 flex items-center justify-between">
        <div><p class="text-xs font-bold text-slate-600">منخرطون نشطون حالياً</p><p class="text-[11px] text-slate-400">عضويتهم سارية اليوم</p></div>
        <p class="text-3xl font-black text-tyadGreen">${d.activeNow}</p>
      </div>
      <div class="divide-y divide-slate-100">
        ${row('إجمالي إنخراطات الفترة المحددة', d.paidCount)}
        ${row('إنخراط منتهي', d.expiredCount, d.expiredCount ? 'text-red-600' : 'text-tyadDark')}
        ${row('الأنشطة المسجلة', d.activitiesCount)}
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
      a.download = `rapport-general-tyad-${yearsFile(years)}.pdf`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('تم تحميل التقرير العام');
      offerArchive(pdf, { category: 'general', title: `التقرير العام — ${yearsShort(years)}`, sourceKey: 'general:' + years.join('-') });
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
