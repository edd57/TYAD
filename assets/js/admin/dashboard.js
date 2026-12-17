import { sb } from '../supabase.js';
import { esc, toast, busy, fmtDate, loadSettings } from '../ui.js';
import { pageHtml, section, infoTable, renderPages, signerFor, today, refCode } from './reports.js';

export function mount(el) {
  el.innerHTML = `
  <div class="space-y-5">
    <div class="card flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="font-black text-tyadDark text-lg"><i class="fa-solid fa-chart-pie text-tyadBlue"></i> لوحة القيادة والإحصائيات العامة</h2>
        <p class="text-xs text-slate-500">نظرة شاملة على المنخرطين، المداخيل، المصاريف، والأنشطة</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button id="dashRefresh" class="btn btn-secondary"><i class="fa-solid fa-rotate"></i> تحديث</button>
        <button id="genFullPdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> التقرير العام (PDF)</button>
      </div>
    </div>

    <div id="dashKpis" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"></div>

    <div class="grid gap-4 lg:grid-cols-2">
      <div class="card space-y-4" id="memberVisual"></div>
      <div class="card space-y-4" id="financeVisual"></div>
    </div>

    <div class="card space-y-3" id="recentActs"></div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let snap = null;

  function calc() {
    const approvedMembers = snap.members.filter((m) => m.status === 'approved');
    const pendingRequests = snap.members.filter((m) => m.status === 'pending');
    const paidMembers = approvedMembers.filter((m) => m.paid);
    const unpaidMembers = approvedMembers.filter((m) => !m.paid);
    const memberIncome = paidMembers.reduce((sum, m) => sum + Number(m.fee || 0), 0);

    const confirmedMoney = snap.donations.filter((d) => d.status === 'confirmed' && d.kind === 'money');
    const confirmedInKind = snap.donations.filter((d) => d.status === 'confirmed' && d.kind === 'in_kind');
    const pendingDonations = snap.donations.filter((d) => d.status === 'pending');
    const donationsIncome = confirmedMoney.reduce((sum, d) => sum + Number(d.amount || 0), 0);

    const totalExpenses = snap.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const totalIncome = memberIncome + donationsIncome;
    const netBalance = totalIncome - totalExpenses;
    const unreadIdeas = snap.ideas.filter((i) => !i.is_read).length;

    return {
      totalMembers: approvedMembers.length,
      paidCount: paidMembers.length,
      unpaidCount: unpaidMembers.length,
      pendingReqCount: pendingRequests.length,
      memberIncome,
      donationsIncome,
      confirmedInKindCount: confirmedInKind.length,
      pendingDonCount: pendingDonations.length,
      totalExpenses,
      totalIncome,
      netBalance,
      activitiesCount: snap.activities.length,
      unreadIdeas,
    };
  }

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
    const d = calc();
    const cards = [
      ['الرصيد الصافي التقديري', `${d.netBalance} د.م`, 'fa-scale-balanced', d.netBalance >= 0 ? 'text-tyadGreen' : 'text-red-600', 'bg-slate-100 text-tyadDark'],
      ['مجموع المصاريف', `${d.totalExpenses} د.م`, 'fa-money-bill-transfer', 'text-red-600', 'bg-red-50 text-red-600'],
      ['مداخيل الانخراط', `${d.memberIncome} د.م`, 'fa-id-badge', 'text-tyadBlue', 'bg-blue-50 text-tyadBlue'],
      ['التبرعات المالية المؤكدة', `${d.donationsIncome} د.م`, 'fa-hand-holding-heart', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['تبرعات عينية مؤكدة', d.confirmedInKindCount, 'fa-gift', 'text-indigo-600', 'bg-indigo-50 text-indigo-600'],
      ['تبرعات قيد الانتظار', d.pendingDonCount, 'fa-clock', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'],
      ['إجمالي المنخرطين', d.totalMembers, 'fa-users', 'text-tyadDark', 'bg-blue-50 text-tyadBlue'],
      ['المنخرطون المؤدون', d.paidCount, 'fa-circle-check', 'text-tyadGreen', 'bg-green-50 text-tyadGreen'],
      ['غير المؤدين', d.unpaidCount, 'fa-hourglass-half', 'text-tyadOrange', 'bg-orange-50 text-tyadOrange'],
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
        ${bar('مؤدون', d.paidCount, d.totalMembers, 'bg-tyadGreen')}
        ${bar('غير مؤدين', d.unpaidCount, d.totalMembers, 'bg-tyadOrange')}
      </div>`;

    const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
    q('#financeVisual').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm"><i class="fa-solid fa-coins text-tyadBlue"></i> المداخيل مقابل المصاريف</h3>
      <div class="space-y-3">
        ${bar('مداخيل الانخراط', d.memberIncome, finMax, 'bg-tyadBlue', ' د.م')}
        ${bar('التبرعات المالية المؤكدة', d.donationsIncome, finMax, 'bg-tyadGreen', ' د.م')}
        ${bar('المصاريف', d.totalExpenses, finMax, 'bg-red-500', ' د.م')}
      </div>`;

    const recent = snap.activities.slice(0, 5);
    q('#recentActs').innerHTML = `
      <h3 class="font-black text-tyadDark text-sm"><i class="fa-solid fa-camera text-indigo-600"></i> أحدث الأنشطة</h3>
      ${recent.length ? `<div class="divide-y">${recent.map((a) => `
        <div class="py-2 flex items-center justify-between gap-2 text-xs">
          <span class="font-bold text-tyadDark truncate">${esc(a.title)}</span>
          <span class="text-slate-400 shrink-0">${fmtDate(a.activity_date || a.created_at)}</span>
        </div>`).join('')}</div>` : '<p class="text-xs text-slate-400">لا توجد أنشطة مسجلة بعد.</p>'}`;
  }

  async function loadAll() {
    const [m, d, e, a, i] = await Promise.all([
      sb.from('members').select('*'),
      sb.from('donations').select('*'),
      sb.from('expenses').select('*'),
      sb.from('activities').select('*').order('created_at', { ascending: false }),
      sb.from('ideas').select('*'),
    ]);
    const err = [m, d, e, a, i].find((x) => x.error)?.error;
    if (err) throw err;
    snap = { members: m.data || [], donations: d.data || [], expenses: e.data || [], activities: a.data || [], ideas: i.data || [] };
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
      const d = calc();
      const s = await loadSettings();
      const sign = await signerFor('أمين المال');
      const ref = refCode('GEN', new Date().toISOString().slice(0, 10));
      const paidPct = d.totalMembers ? Math.round((d.paidCount / d.totalMembers) * 100) : 0;
      const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
      const pdfBar = (lbl, val, max, col, unit = '') => {
        const pct = max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0;
        return `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:3px"><span>${esc(lbl)}</span><span>${val}${unit} (${pct}%)</span></div><div style="width:100%;height:12px;background:#e2e8f0;border-radius:6px;overflow:hidden"><div style="width:${pct}%;height:100%;background:${col}"></div></div></div>`;
      };
      const body = `
        ${section('إحصائيات المنخرطين')}
        ${infoTable([
          ['إجمالي المنخرطين المعتمدين', String(d.totalMembers)],
          ['المنخرطون المؤدون', `${d.paidCount} (${paidPct}%)`],
          ['المنخرطون غير المؤدين', String(d.unpaidCount)],
          ['طلبات الانخراط قيد الانتظار', String(d.pendingReqCount)],
        ])}
        ${section('الملخص المالي')}
        ${infoTable([
          ['مداخيل واجبات الانخراط', `${d.memberIncome} درهم`],
          ['التبرعات المالية المؤكدة', `${d.donationsIncome} درهم`],
          ['مجموع المداخيل المالية', `<b>${d.totalIncome} درهم</b>`],
          ['مجموع المصاريف', `<b style="color:#dc2626">${d.totalExpenses} درهم</b>`],
          ['الرصيد الصافي التقديري', `<b style="color:${d.netBalance >= 0 ? '#1EA83C' : '#dc2626'}">${d.netBalance} درهم</b>`],
        ])}
        ${section('تمثيل بياني مختصر')}
        <div style="background:#f8fafc;border:1px solid #e2e8f0;padding:12px 16px;border-radius:8px">
          ${pdfBar('مداخيل الانخراط', d.memberIncome, finMax, '#1D63B8', ' درهم')}
          ${pdfBar('التبرعات المالية المؤكدة', d.donationsIncome, finMax, '#1EA83C', ' درهم')}
          ${pdfBar('المصاريف', d.totalExpenses, finMax, '#dc2626', ' درهم')}
        </div>
        ${section('التبرعات العينية والأنشطة والأفكار')}
        ${infoTable([
          ['التبرعات العينية المؤكدة', String(d.confirmedInKindCount)],
          ['التبرعات قيد الانتظار', String(d.pendingDonCount)],
          ['عدد الأنشطة المسجلة', String(d.activitiesCount)],
          ['الأفكار الواردة (غير المقروءة)', `${snap.ideas.length} (${d.unreadIdeas} غير مقروءة)`],
        ])}`;

      const html = pageHtml({
        s, title: 'التقرير العام للجمعية', ref, dateText: 'حرر بتاريخ: ' + today(),
        body, sign, pageNo: 1, pages: 1, footNote: `تقرير عام صادر بتاريخ ${today()}`
      });
      const { pdf } = await renderPages([html]);
      const url = URL.createObjectURL(pdf);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rapport-general-tyad-${new Date().toISOString().slice(0, 10)}.pdf`;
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
      catch (e) { toast(e.message || 'تعذر تحميل لوحة القيادة', 'err'); }
    }
  };
}
