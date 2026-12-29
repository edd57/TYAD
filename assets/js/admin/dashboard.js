import { loadPayments } from './store.js';
import { sb } from '../supabase.js';
import { esc, toast, busy, fmtDate } from '../ui.js';
import { renderPages, setLandscape } from './reports.js';
import { mountYearBar, getYears, registerYears, yearsFile, yearsShort } from './years.js';
import { computeScope } from './scope.js';
import { buildFullReport } from './fullreport.js';
import { offerArchive } from './archive-save.js';
import { icon, toolBtn, pageHeader, emptyState, loadingState, errorState } from './ds.js';

export function mount(el) {
  el.innerHTML = `
    <div class="space-y-4">
      ${pageHeader({
        iconName: 'pie-chart',
        title: 'ملخص وإحصائيات عامة',
        subtitle: 'نظرة شاملة على المنخرطين، المداخيل، المصاريف، والأنشطة',
        actionsHtml: `
          ${toolBtn('refresh', { id: 'dashRefresh' })}
          ${toolBtn('pdf', { id: 'genFullPdf', label: 'التقرير العام (PDF)' })}
        `,
      })}

      <div class="card !p-3.5 sm:!p-4">
        <div id="yearBar" class="min-w-0"></div>
      </div>

      <div id="dashBody">
        ${loadingState('جارٍ تحميل الإحصائيات...')}
      </div>
    </div>`;

  const q = (s) => el.querySelector(s);
  let snap = null;
  const yearBar = mountYearBar(q('#yearBar'), () => snap && render());

  const scope = () => computeScope(snap, getYears());
  const n = (v) => Number(v || 0).toLocaleString('en-US');

  const bar = (label, val, max, colorClass) => {
    const pct = max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0;
    return `<div>
      <div class="flex justify-between text-xs font-bold mb-1">
        <span class="text-slate-600">${esc(label)}</span>
        <span class="text-tyadDark">${n(val)} د.م</span>
      </div>
      <div class="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div class="h-full ${colorClass} transition-all duration-300 rounded-full" style="width:${pct}%"></div>
      </div>
    </div>`;
  };

  const row = (label, value, tone = 'text-tyadDark') => `
    <div class="flex items-center justify-between py-2.5 text-sm">
      <span class="text-slate-600 font-bold">${label}</span>
      <span class="font-black ${tone}">${value}</span>
    </div>`;

  function render() {
    const sc = scope(), d = sc.d;
    const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
    const recent = sc.activities.slice(0, 5);

    q('#dashBody').innerHTML = `
      <div class="space-y-4">
        <div class="grid gap-4 lg:grid-cols-3">
          <div class="rounded-2xl bg-tyadDark text-white p-5 sm:p-6 shadow-sm flex flex-col justify-between">
            <div>
              <p class="text-xs font-bold text-blue-200 flex items-center gap-1.5">${icon('wallet', 'w-4 h-4')}<span>الرصيد الصافي للجمعية</span></p>
              <p class="mt-2 text-3xl sm:text-4xl font-black ${d.treasury < 0 ? 'text-red-300' : 'text-white'}"><span dir="ltr" class="inline-block">${n(d.treasury)}</span> <span class="text-base font-bold text-blue-200">د.م</span></p>
            </div>
            <div class="mt-5 pt-3.5 border-t border-white/15 grid grid-cols-2 gap-3 text-xs">
              <div><p class="text-blue-200 font-bold">إجمالي المداخيل</p><p class="mt-0.5 text-base font-black"><span dir="ltr" class="inline-block">${n(d.allIncome)}</span> د.م</p></div>
              <div><p class="text-blue-200 font-bold">إجمالي المصاريف</p><p class="mt-0.5 text-base font-black"><span dir="ltr" class="inline-block">${n(d.allExpenses)}</span> د.م</p></div>
            </div>
          </div>

          <div class="card !p-4 sm:!p-5 space-y-4">
            <h3 class="font-black text-tyadDark text-sm flex items-center gap-1.5">${icon('coins', 'w-4 h-4 text-tyadBlue')}<span>مالية الفترة المحددة</span></h3>
            <div class="space-y-3">
              ${bar('مداخيل الانخراط', d.memberIncome, finMax, 'bg-tyadBlue')}
              ${bar('التبرعات المالية', d.donationsIncome, finMax, 'bg-tyadGreen')}
              ${bar('المصاريف', d.totalExpenses, finMax, 'bg-red-500')}
            </div>
            <div class="divide-y divide-slate-100 border-t border-slate-100">
              ${row('تبرعات عينية مؤكدة', d.confirmedInKindCount)}
            </div>
          </div>

          <div class="card !p-4 sm:!p-5 space-y-4">
            <h3 class="font-black text-tyadDark text-sm flex items-center gap-1.5">${icon('users', 'w-4 h-4 text-tyadGreen')}<span>المنخرطون</span></h3>
            <div class="rounded-xl bg-green-50 border border-green-100 px-4 py-3 flex items-center justify-between">
              <div><p class="text-xs font-bold text-slate-700">منخرطون نشطون حالياً</p><p class="text-[11px] text-slate-500">عضويتهم سارية اليوم</p></div>
              <p class="text-3xl font-black text-tyadGreen">${d.activeNow}</p>
            </div>
            <div class="divide-y divide-slate-100">
              ${row('إجمالي إنخراطات الفترة المحددة', d.paidCount)}
              ${row('إنخراط منتهي', d.expiredCount, d.expiredCount ? 'text-red-600' : 'text-tyadDark')}
              ${row('الأنشطة المسجلة', d.activitiesCount)}
            </div>
          </div>
        </div>

        <div class="card !p-4 sm:!p-5 space-y-3">
          <h3 class="font-black text-tyadDark text-sm flex items-center gap-1.5">${icon('camera', 'w-4 h-4 text-indigo-600')}<span>أحدث الأنشطة</span></h3>
          ${recent.length
            ? `<div class="divide-y divide-slate-100">${recent.map((a) => `
              <div class="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
                <span class="font-bold text-tyadDark truncate">${esc(a.title)}</span>
                <span class="text-xs text-slate-400 shrink-0">${fmtDate(a.activity_date || a.created_at)}</span>
              </div>`).join('')}</div>`
            : emptyState({ iconName: 'camera', title: 'لا توجد أنشطة مسجلة خلال هذه الفترة' })}
        </div>
      </div>`;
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

  q('#dashBody').onclick = (e) => { if (e.target.closest('[data-retry]')) loadAll().catch((err) => { q('#dashBody').innerHTML = errorState(err.message, 'data-retry'); }); };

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
      catch (e) {
        q('#dashBody').innerHTML = errorState(e.message || 'تعذر التحميل', 'data-retry');
        toast(e.message || 'تعذر التحميل', 'err');
      }
    }
  };
}
