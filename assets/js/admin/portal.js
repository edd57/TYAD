// Member accounts: the same design system as the admin panel, strictly read-only.
// Every number and row comes from the member_portal() database function, which already strips sensitive columns.
// There is no add / edit / delete / approve anywhere on these screens.
import { sb } from '../supabase.js';
import { $, esc, toast, fmtDate, fmtDateTime, fmtStamp, attachLink, busy } from '../ui.js';
import { mountYearBar, getYears, inYears, registerYears, yearsLabel, yearsFile } from './years.js';
import { computeScope, memberScope, countExpired, activeMembersNow, addYear } from './scope.js';
import { expiryOf } from './store.js';
import { exportXlsx, exportPdf } from './export.js';
import { mountNav } from './nav.js';
import { icon, badge, actBtn, toolBtn, pageHeader, statCards, toolbar, renderDataList, detailModal, loadingState, errorState, emptyState } from './ds.js';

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
const runExport = (btn, fn, spec) => async () => {
  busy(btn, true, 'جارٍ التحضير...');
  try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); } finally { busy(btn, false); }
};
const printTable = (title, heads, rows) => {
  document.getElementById('printArea').innerHTML = `<div dir="rtl"><h2 style="text-align:center;font-weight:900">${esc(title)}</h2><table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:10px"><tr>${heads.map((h) => `<th style="border:1px solid #999;padding:4px;background:#eee">${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #999;padding:4px">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  print();
};

function avatarHtml(m, size = 'w-9 h-9') {
  return `<div class="${size} rounded-full bg-blue-50 border border-blue-100 overflow-hidden flex items-center justify-center font-black text-tyadBlue text-xs shrink-0">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc((m.full_name || '?')[0])}</div>`;
}

/* ───────────────────────── dashboard ───────────────────────── */
function dashboard(el) {
  el.innerHTML = `<div class="space-y-4">
    ${pageHeader({
      iconName: 'pie-chart',
      title: 'ملخص وإحصائيات عامة',
      subtitle: 'نظرة شاملة على المنخرطين، المداخيل، المصاريف، والأنشطة',
    })}
    <div class="card !p-3.5 sm:!p-4"><div id="yearBar"></div></div>
    <div id="dashBody">${loadingState('جارٍ تحميل الإحصائيات...')}</div>
  </div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  const bar = (label, val, max, c) => `<div><div class="flex justify-between text-xs font-bold mb-1"><span class="text-slate-600">${esc(label)}</span><span class="text-tyadDark">${n(val)} د.م</span></div>
    <div class="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full ${c} transition-all duration-300 rounded-full" style="width:${max > 0 ? Math.min(100, Math.round((val / max) * 100)) : 0}%"></div></div></div>`;
  const row = (label, value, tone = 'text-tyadDark') => `<div class="flex items-center justify-between py-2.5 text-sm"><span class="text-slate-600 font-bold">${label}</span><span class="font-black ${tone}">${value}</span></div>`;

  function render() {
    const snap = { members: arr('members'), payments: arr('payments'), donations: arr('donations'), expenses: arr('expenses'), activities: arr('activities'), ideas: [] };
    const sc = computeScope(snap, getYears()), d = sc.d;
    const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
    const recent = sc.activities.slice(0, 5);

    q('#dashBody').innerHTML = `<div class="space-y-4">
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
          <div class="space-y-3">${bar('مداخيل الانخراط', d.memberIncome, finMax, 'bg-tyadBlue')}${bar('التبرعات المالية', d.donationsIncome, finMax, 'bg-tyadGreen')}${bar('المصاريف', d.totalExpenses, finMax, 'bg-red-500')}</div>
          <div class="divide-y divide-slate-100 border-t border-slate-100">${row('تبرعات عينية مؤكدة', d.confirmedInKindCount)}</div>
        </div>
        <div class="card !p-4 sm:!p-5 space-y-4">
          <h3 class="font-black text-tyadDark text-sm flex items-center gap-1.5">${icon('users', 'w-4 h-4 text-tyadGreen')}<span>المنخرطون</span></h3>
          <div class="rounded-xl bg-green-50 border border-green-100 px-4 py-3 flex items-center justify-between">
            <div><p class="text-xs font-bold text-slate-700">منخرطون نشطون حالياً</p><p class="text-[11px] text-slate-500">عضويتهم سارية اليوم</p></div>
            <p class="text-3xl font-black text-tyadGreen">${d.activeNow}</p>
          </div>
          <div class="divide-y divide-slate-100">${row('إجمالي إنخراطات الفترة المحددة', d.paidCount)}${row('إنخراط منتهي', d.expiredCount, d.expiredCount ? 'text-red-600' : 'text-tyadDark')}${row('الأنشطة المسجلة', d.activitiesCount)}</div>
        </div>
      </div>
      <div class="card !p-4 sm:!p-5 space-y-3">
        <h3 class="font-black text-tyadDark text-sm flex items-center gap-1.5">${icon('camera', 'w-4 h-4 text-indigo-600')}<span>أحدث الأنشطة</span></h3>
        ${recent.length ? `<div class="divide-y divide-slate-100">${recent.map((a) => `<div class="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"><span class="font-bold text-tyadDark truncate">${esc(a.title)}</span><span class="text-xs text-slate-400 shrink-0">${fmtDate(a.activity_date || a.created_at)}</span></div>`).join('')}</div>`
          : emptyState({ iconName: 'camera', title: 'لا توجد أنشطة مسجلة خلال هذه الفترة' })}
      </div>
    </div>`;
  }
  const show = async () => { await load(); yearBar.refresh(); render(); };
  return { show };
}

/* ───────────────────────── members (only fields returned by member_portal) ───────────────────────── */
function members(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div id="kpis" class="grid grid-cols-2 lg:grid-cols-4 gap-3"></div>
    ${toolbar({
      yearBarId: 'yearBar',
      searchId: 'q',
      searchPlaceholder: 'بحث بالاسم...',
      filtersHtml: `
        <select id="fTitle" class="inp lg:!w-auto"><option value="">كل الصفات</option><option>منخرط</option><option>عضو</option><option>عضو شرفي</option></select>
        <select id="sortSel" class="inp lg:!w-auto">
          <option value="pay_date:desc">الأحدث أداءً أولاً</option>
          <option value="pay_date:asc">الأقدم أداءً أولاً</option>
          <option value="full_name:asc">الاسم (أ ← ي)</option>
          <option value="amount:desc">الأعلى مبلغاً أولاً</option>
        </select>`,
      actionsHtml: `
        ${toolBtn('xlsx', { id: 'xlsxBtn' })}
        ${toolBtn('pdf', { id: 'pdfBtn' })}
        ${toolBtn('print', { id: 'printBtn' })}
      `,
    })}
    <div id="listHost">${loadingState('جارٍ تحميل لائحة المنخرطين...')}</div>
  </div>`;

  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  let scoped = [], periodIncome = 0, sort = { key: 'pay_date', dir: 'desc' };

  const payDateOf = (r) => (r.status === 'paid' ? r.pay?.paid_at : r.status === 'expired' ? expiryOf(r.m) : r.m.created_at) || '';
  const expiryDateOf = (r) => (r.status === 'pending' ? '' : (r.pay && ((r.pay.paid_at === r.m.paid_at && r.m.expires_at) || r.pay.expires_at || addYear(r.pay.paid_at))) || expiryOf(r.m));
  const statusText = (r) => (r.expiredNow || r.status === 'expired' ? 'منتهية' : r.status === 'paid' ? 'مؤدى' : 'غير مؤدى');
  const statusBadge = (r) => (r.expiredNow || r.status === 'expired' ? badge('منخرط سابق', 'red') : r.status === 'paid' ? badge('منخرط', 'green') : badge('غير مؤدى', 'orange'));
  const role = (m) => [m.title, m.board_position].filter(Boolean).join(' — ');

  const filtered = () => {
    const t = q('#q').value.trim().toLowerCase(), ti = q('#fTitle').value, dir = sort.dir === 'asc' ? 1 : -1;
    const rank = { paid: 0, expired: 1, pending: 2 };
    const val = (r, k) => {
      if (k === 'full_name') return r.m.full_name || '';
      if (k === 'title') return r.m.title || '';
      if (k === 'board_position') return r.m.board_position || '';
      if (k === 'status') return rank[r.status] ?? 9;
      if (k === 'expiry_date') return expiryDateOf(r) || '';
      if (k === 'amount') return Number(r.amount || 0);
      return payDateOf(r);
    };
    return scoped
      .filter((r) => (!t || (r.m.full_name || '').toLowerCase().includes(t)) && (!ti || r.m.title === ti))
      .sort((a, b) => {
        if (sort.key === 'pay_date' && rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
        const va = val(a, sort.key), vb = val(b, sort.key);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        if (sort.key === 'full_name') return String(va).localeCompare(String(vb), 'ar') * dir;
        return (va < vb ? -1 : va > vb ? 1 : 0) * (a.status === 'pending' && sort.key === 'pay_date' ? -1 : dir);
      });
  };

  const COLUMNS = [
    {
      key: 'member', label: 'المنخرط', sortKey: 'full_name', hideOnCard: true,
      render: (r) => `<div class="flex items-center gap-2.5 min-w-[160px]">
        ${avatarHtml(r.m)}
        <div class="min-w-0">
          <p class="font-extrabold text-tyadDark truncate">${esc(r.m.full_name)}</p>
        </div>
      </div>`,
    },
    { key: 'title', label: 'الصفة', sortKey: 'title', nowrap: true, render: (r) => badge(r.m.title || '—', 'green') },
    { key: 'board_position', label: 'المنصب', sortKey: 'board_position', nowrap: true, render: (r) => r.m.board_position ? badge(r.m.board_position, 'blue', 'star') : '<span class="text-slate-300">—</span>' },
    { key: 'status', label: 'الحالة', sortKey: 'status', nowrap: true, hideOnCard: true, render: (r) => statusBadge(r) },
    { key: 'pay_date', label: 'تاريخ الأداء', sortKey: 'pay_date', nowrap: true, render: (r) => r.pay?.paid_at ? `<span class="text-xs text-slate-600">${fmtDate(r.pay.paid_at)}</span>` : '<span class="text-slate-300">—</span>' },
    { key: 'expiry_date', label: 'تاريخ الانتهاء', sortKey: 'expiry_date', nowrap: true, render: (r) => { const d = expiryDateOf(r); return d ? `<span class="text-xs ${r.expiredNow ? 'text-red-600 font-bold' : 'text-slate-600'}">${fmtDate(d)}</span>` : '<span class="text-slate-300">—</span>'; } },
    { key: 'amount', label: 'المبلغ المؤدى', sortKey: 'amount', nowrap: true, render: (r) => r.amount ? `<span class="font-black text-tyadGreen text-xs">${r.amount} د.م</span>` : '<span class="text-slate-300">—</span>' },
  ];

  function render() {
    const all = memberScope(arr('members'), arr('payments'), getYears());
    scoped = all.filter((r) => !r.superseded);
    periodIncome = all.reduce((s, r) => s + r.amount, 0);

    q('#headHost').innerHTML = pageHeader({
      iconName: 'users',
      title: 'المنخرطون',
      subtitle: `لائحة المنخرطين — الفترة: ${yearsLabel()}`,
      countHtml: badge(`${scoped.length} سجل`, 'blue'),
    });

    q('#kpis').innerHTML = statCards([
      { label: 'إجمالي الإنخراطات', value: scoped.length, icon: 'users', tone: 'dark' },
      { label: 'إنخراط نشيط', value: activeMembersNow(arr('members')), icon: 'user-check', tone: 'green' },
      { label: 'إنخراط منتهي', value: countExpired(scoped), icon: 'user-x', tone: 'red' },
      { label: 'مداخيل الإنخراط', value: periodIncome + ' د.م', icon: 'coins', tone: 'indigo' },
    ]);

    const L = filtered();
    const gk = (r) => (r.status === 'paid' ? r.pay.paid_at.slice(0, 4) : r.status === 'expired' ? 'x' : '');
    const gl = (k, c) => `${k === 'x' ? 'إنخراط منتهي' : k ? 'عضوية سنة ' + k : 'في انتظار الأداء'} (${c})`;

    renderDataList(q('#listHost'), {
      items: L,
      columns: COLUMNS,
      getId: (r) => r.m.id,
      sort,
      groupKey: sort.key === 'pay_date' ? gk : null,
      groupLabel: gl,
      clickable: true,
      cardHeader: (r) => ({
        avatar: avatarHtml(r.m, 'w-11 h-11'),
        title: esc(r.m.full_name),
        subtitle: role(r.m),
        badge: statusBadge(r),
      }),
      empty: { iconName: 'users', title: 'لا توجد نتائج مطابقة' },
    });
  }

  function openDetails(r) {
    const m = r.m;
    detailModal({
      avatar: avatarHtml(m, 'w-14 h-14'),
      title: esc(m.full_name),
      badges: `${statusBadge(r)}${badge(m.title || '—', 'slate')}${m.board_position ? badge(m.board_position, 'blue', 'star') : ''}`,
      sections: [
        {
          title: 'معلومات العضوية', icon: 'id-card',
          fields: [
            ['الصفة', esc(m.title || '—')],
            ['المنصب في المكتب', esc(m.board_position || '')],
            ['تاريخ الأداء', r.pay?.paid_at ? fmtDate(r.pay.paid_at) : ''],
            ['تاريخ الانتهاء', expiryDateOf(r) ? fmtDate(expiryDateOf(r)) : ''],
            ['المبلغ المؤدى', r.amount ? `<b class="text-tyadGreen">${r.amount} د.م</b>` : ''],
          ],
        },
      ],
    });
  }

  q('#listHost').onclick = (e) => {
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); return; }
    const row = e.target.closest('[data-row][data-id]');
    if (row) { const found = scoped.find((r) => String(r.m.id) === row.dataset.id); if (found) openDetails(found); }
  };

  const spec = () => ({
    title: 'لائحة المنخرطين — ' + yearsLabel(), sheet: 'المنخرطون', filename: 'members-' + yearsFile(),
    rows: filtered(), footer: `مجموع واجبات الانخراط المؤداة (${yearsLabel()}): ${periodIncome} د.م`,
    columns: [{ h: 'الاسم', v: (r) => r.m.full_name }, { h: 'الصفة', v: (r) => role(r.m) }, { h: 'الأداء', v: (r) => statusText(r) },
      { h: 'تاريخ الأداء', v: (r) => r.pay?.paid_at || '' }, { h: 'تاريخ الانتهاء', v: (r) => expiryDateOf(r) },
      { h: 'الواجب المؤدى (د.م)', v: (r) => r.amount }],
  });
  q('#xlsxBtn').onclick = runExport(q('#xlsxBtn'), exportXlsx, spec);
  q('#pdfBtn').onclick = runExport(q('#pdfBtn'), exportPdf, spec);
  q('#printBtn').onclick = () => printTable('لائحة المنخرطين — ' + yearsLabel(), ['الاسم', 'الصفة', 'الأداء', 'تاريخ الأداء', 'الواجب المؤدى (د.م)'], filtered().map((r) => [r.m.full_name, role(r.m), statusText(r), r.pay?.paid_at || '', r.amount]));
  ['#q', '#fTitle'].forEach((s) => (q(s).oninput = render));
  q('#sortSel').onchange = () => { const [k, d] = q('#sortSel').value.split(':'); sort = { key: k, dir: d }; render(); };
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── donations ───────────────────────── */
const METHODS = { cash: 'نقداً', bank: 'تحويل بنكي', wire: 'حوالة (Wafacash / …)', cheque: 'شيك', other: 'أخرى' };
function donations(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3" id="stats"></div>
    ${toolbar({
      yearBarId: 'yearBar',
      searchId: 's',
      searchPlaceholder: 'بحث بالاسم / المادة...',
      actionsHtml: `${toolBtn('xlsx', { id: 'xlsx' })}${toolBtn('pdf', { id: 'pdf' })}`,
    })}
    <div id="listHost">${loadingState('جارٍ تحميل التبرعات...')}</div>
  </div>`;
  const q = (s) => el.querySelector(s);
  let sort = { key: 'donated_at', dir: 'desc' };
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  const inFrame = () => arr('donations').filter((r) => inYears(r.donated_at));
  const visible = () => {
    const t = q('#s').value.trim().toLowerCase(), dir = sort.dir === 'asc' ? 1 : -1;
    const val = (r, k) => (k === 'amount' ? (r.kind === 'money' ? Number(r.amount || 0) : -1) : String(r[k] || ''));
    return inFrame()
      .filter((r) => !t || [r.name, r.item].join(' ').toLowerCase().includes(t))
      .sort((a, b) => {
        const va = val(a, sort.key), vb = val(b, sort.key);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
      });
  };
  const COLUMNS = [
    { key: 'donated_at', label: 'التاريخ', sortKey: 'donated_at', nowrap: true, render: (r) => `<span class="text-xs text-slate-500">${fmtDate(r.donated_at)}</span>` },
    { key: 'name', label: 'المتبرع', sortKey: 'name', hideOnCard: true, render: (r) => `<b class="text-tyadDark">${esc(r.name)}</b>` },
    { key: 'donation', label: 'التبرع', sortKey: 'amount', render: (r) => r.kind === 'in_kind' ? `<div class="flex flex-wrap items-center gap-1.5">${badge('عيني', 'indigo')}<b>${esc(r.item)}</b></div>` : `<b class="text-tyadGreen">${Number(r.amount)} د.م</b>` },
    { key: 'method', label: 'المصدر', sortKey: 'method', nowrap: true, render: (r) => `<span class="text-xs">${METHODS[r.method] || esc(r.method || '—')}</span>` },
    { key: 'status', label: 'الحالة', nowrap: true, hideOnCard: true, render: () => badge('مؤكد', 'green') },
  ];
  const spec = () => {
    const L = visible(), total = L.filter((r) => r.kind === 'money').reduce((s, r) => s + Number(r.amount), 0);
    return { title: 'سجل التبرعات — ' + yearsLabel(), sheet: 'التبرعات', filename: 'donations-' + yearsFile(), rows: L, footer: `مجموع التبرعات المالية (${yearsLabel()}): ${total} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.donated_at) }, { h: 'المتبرع', v: (r) => r.name }, { h: 'النوع', v: (r) => (r.kind === 'in_kind' ? 'عيني' : 'مالي') },
      { h: 'المبلغ (د.م)', v: (r) => (r.kind === 'money' ? Number(r.amount) : '') }, { h: 'التبرع العيني', v: (r) => r.item || '' }, { h: 'المصدر', v: (r) => METHODS[r.method] || r.method || '' }] };
  };
  q('#xlsx').onclick = runExport(q('#xlsx'), exportXlsx, spec); q('#pdf').onclick = runExport(q('#pdf'), exportPdf, spec);
  function render() {
    const conf = inFrame(), money = conf.filter((r) => r.kind === 'money');
    q('#headHost').innerHTML = pageHeader({ iconName: 'heart-handshake', title: 'التبرعات', subtitle: `سجل التبرعات المؤكدة — الفترة: ${yearsLabel()}`, countHtml: badge(`${conf.length} عملية`, 'green') });
    q('#stats').innerHTML = statCards([
      { label: 'مجموع التبرعات المالية', value: money.reduce((s, r) => s + Number(r.amount), 0) + ' د.م', icon: 'coins', tone: 'green' },
      { label: 'عدد التبرعات المؤكدة', value: conf.length, icon: 'circle-check', tone: 'blue' },
      { label: 'تبرعات عينية', value: conf.filter((r) => r.kind === 'in_kind').length, icon: 'gift', tone: 'indigo' },
    ]);
    renderDataList(q('#listHost'), {
      items: visible(),
      columns: COLUMNS,
      getId: (r, i) => r.id ?? String(i),
      sort,
      cardHeader: (r) => ({ title: esc(r.name), subtitle: fmtDate(r.donated_at), badge: badge('مؤكد', 'green') }),
      empty: { iconName: 'heart-handshake', title: 'لا توجد تبرعات خلال هذه الفترة' },
    });
  }
  q('#listHost').onclick = (e) => { const sbBtn = e.target.closest('[data-sort]'); if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); } };
  q('#s').oninput = render;
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── expenses ───────────────────────── */
function expenses(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3" id="stats"></div>
    ${toolbar({
      yearBarId: 'yearBar',
      searchId: 's',
      searchPlaceholder: 'بحث في سبب الصرف / المنفذ...',
      actionsHtml: `${toolBtn('xlsx', { id: 'xlsx' })}${toolBtn('pdf', { id: 'pdf' })}`,
    })}
    <div id="listHost">${loadingState('جارٍ تحميل المصاريف...')}</div>
  </div>`;
  const q = (s) => el.querySelector(s);
  let sort = { key: 'spent_at', dir: 'desc' };
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  const inFrame = () => arr('expenses').filter((r) => inYears(r.spent_at));
  const filtered = () => {
    const t = q('#s').value.trim().toLowerCase(), dir = sort.dir === 'asc' ? 1 : -1;
    const val = (r, k) => (k === 'amount' ? Number(r.amount || 0) : String(r[k] || ''));
    return inFrame()
      .filter((r) => !t || [r.purpose, r.spent_by].join(' ').toLowerCase().includes(t))
      .sort((a, b) => {
        const va = val(a, sort.key), vb = val(b, sort.key);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
      });
  };
  const sum = (a) => a.reduce((s, r) => s + Number(r.amount), 0);
  const reportBtn = (u) => (/^https:/.test(u || '') ? actBtn('pdf', { href: u, attrs: 'target="_blank" rel="noopener"', title: 'تقرير المصروف (PDF)', iconOnly: false }) : '<span class="text-slate-300">—</span>');
  const COLUMNS = [
    { key: 'spent_at', label: 'التاريخ', sortKey: 'spent_at', nowrap: true, render: (r) => `<span class="text-xs text-slate-500">${fmtDate(r.spent_at)}</span>` },
    { key: 'amount', label: 'المبلغ', sortKey: 'amount', nowrap: true, hideOnCard: true, render: (r) => `<b class="text-tyadOrange">${Number(r.amount)} د.م</b>` },
    { key: 'purpose', label: 'صُرف في', sortKey: 'purpose', hideOnCard: true, render: (r) => `<b class="text-tyadDark">${esc(r.purpose)}</b>` },
    { key: 'spent_by', label: 'المنفذ', sortKey: 'spent_by', nowrap: true, render: (r) => `<span class="text-xs font-bold text-slate-700">${esc(r.spent_by || '—')}</span>` },
    { key: 'proof', label: 'الإثبات', render: (r) => attachLink(r.proof) },
    { key: 'report', label: 'التقرير', hideOnCard: true, render: (r) => reportBtn(r.report) },
  ];
  function render() {
    const now = new Date(), frame = inFrame(), month = frame.filter((r) => { const d = new Date(r.spent_at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    q('#headHost').innerHTML = pageHeader({ iconName: 'arrow-left-right', title: 'المصاريف', subtitle: `سجل النفقات — الفترة: ${yearsLabel()}`, countHtml: badge(`${frame.length} عملية`, 'orange') });
    q('#stats').innerHTML = statCards([
      { label: 'مجموع المصاريف', value: sum(frame) + ' د.م', icon: 'coins', tone: 'orange' },
      { label: 'مصاريف هذا الشهر', value: sum(month) + ' د.م', icon: 'calendar', tone: 'blue' },
      { label: 'عدد العمليات', value: frame.length, icon: 'file-text', tone: 'dark' },
    ]);
    renderDataList(q('#listHost'), {
      items: filtered(),
      columns: COLUMNS,
      getId: (r, i) => r.id ?? String(i),
      sort,
      renderActions: (r, mode) => (mode === 'card' && /^https:/.test(r.report || '')) ? reportBtn(r.report) : '',
      cardHeader: (r) => ({ title: esc(r.purpose), subtitle: fmtDate(r.spent_at), badge: badge(`${Number(r.amount)} د.م`, 'orange') }),
      empty: { iconName: 'arrow-left-right', title: 'لا توجد مصاريف خلال هذه الفترة' },
    });
  }
  q('#listHost').onclick = (e) => { const sbBtn = e.target.closest('[data-sort]'); if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); } };
  const spec = () => {
    const L = filtered();
    return { title: 'سجل المصاريف — ' + yearsLabel(), sheet: 'المصاريف', filename: 'expenses-' + yearsFile(), rows: L, footer: `مجموع المصاريف (${yearsLabel()}): ${sum(L)} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.spent_at) }, { h: 'المبلغ (د.م)', v: (r) => Number(r.amount) }, { h: 'صُرف في', v: (r) => r.purpose }, { h: 'المنفذ', v: (r) => r.spent_by || '' }] };
  };
  q('#xlsx').onclick = runExport(q('#xlsx'), exportXlsx, spec); q('#pdf').onclick = runExport(q('#pdf'), exportPdf, spec);
  q('#s').oninput = render;
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── activities ───────────────────────── */
function community(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="card !p-3.5 sm:!p-4"><div id="yearBar"></div></div>
    <div id="acts" class="grid grid-cols-1 gap-3 lg:grid-cols-2">${loadingState('جارٍ تحميل الأنشطة...')}</div>
  </div>`;
  const q = (s) => el.querySelector(s);
  const yearBar = mountYearBar(q('#yearBar'), () => data && render());
  function render() {
    const shown = arr('activities').filter((x) => inYears(x.activity_date || x.created_at));
    q('#headHost').innerHTML = pageHeader({ iconName: 'megaphone', title: 'الأنشطة والإنجازات', subtitle: `الأنشطة المسجلة — الفترة: ${yearsLabel()}`, countHtml: badge(`${shown.length} نشاط`, 'blue') });
    q('#acts').innerHTML = shown.map((x) => `
      <article class="ds-record-card">
        <div class="flex items-start gap-3 min-w-0">
          ${x.photo_url
            ? `<img src="${esc(x.photo_url)}" class="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-200" alt="">`
            : `<div class="w-16 h-16 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">${icon('image', 'w-5 h-5')}</div>`}
          <div class="flex-1 min-w-0">
            <p class="font-black text-tyadDark text-sm leading-snug">${esc(x.title)}</p>
            <p class="text-[11px] text-slate-500 font-semibold mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>${fmtDate(x.activity_date || x.created_at)}</span>
              ${x.location ? `<span>• ${esc(x.location)}</span>` : ''}
              <span class="inline-flex items-center gap-1">${icon('image', 'w-3 h-3')} ${x.n_photos || 0}</span>
            </p>
            ${x.description ? `<p class="text-xs text-slate-600 mt-1 line-clamp-2 break-words">${esc(x.description)}</p>` : ''}
          </div>
        </div>
        ${/^https:/.test(x.report || '') ? `<div class="ds-card-actions">${actBtn('pdf', { href: x.report, attrs: 'target="_blank" rel="noopener"', label: 'تقرير النشاط (PDF)', iconOnly: false })}</div>` : ''}
      </article>`).join('') || `<div class="lg:col-span-2">${emptyState({ iconName: 'camera', title: 'لا توجد أنشطة خلال هذه الفترة' })}</div>`;
  }
  return { show: async () => { await load(); yearBar.refresh(); render(); } };
}

/* ───────────────────────── history ───────────────────────── */
const ACT = { INSERT: ['إضافة', 'green'], UPDATE: ['تعديل', 'blue'], DELETE: ['حذف', 'red'] };
const ENT = { members: 'منخرط', donations: 'تبرع', activities: 'نشاط', expenses: 'مصروف' };
function audit(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    ${toolbar({
      searchId: 'who',
      searchPlaceholder: 'بحث باسم المستخدم...',
      filtersHtml: `<select id="ent" class="inp lg:!w-auto"><option value="">كل الأنواع</option>${Object.entries(ENT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`,
      actionsHtml: toolBtn('refresh', { id: 'reload' }),
    })}
    <div id="listHost">${loadingState('جارٍ تحميل سجل العمليات...')}</div>
  </div>`;
  const q = (s) => el.querySelector(s);
  let sort = { key: 'created_at', dir: 'desc' };
  const COLUMNS = [
    { key: 'created_at', label: 'الوقت', sortKey: 'created_at', nowrap: true, render: (r) => `<span class="text-xs text-slate-500">${fmtDateTime(r.created_at)}</span>` },
    { key: 'user_name', label: 'المستخدم', sortKey: 'user_name', nowrap: true, hideOnCard: true, render: (r) => `<b class="text-tyadDark">${esc(r.user_name || '—')}</b>` },
    { key: 'action', label: 'العملية', sortKey: 'action', nowrap: true, hideOnCard: true, render: (r) => { const [l, t] = ACT[r.action] || [r.action, 'slate']; return badge(l, t); } },
    { key: 'summary', label: 'العنصر', cardFull: true, render: (r) => `<span class="text-xs text-slate-400 font-bold">${ENT[r.entity] || esc(r.entity)}</span> <b>${esc(r.summary || '')}</b>` },
  ];
  const render = () => {
    const w = q('#who').value.trim().toLowerCase(), e = q('#ent').value, dir = sort.dir === 'asc' ? 1 : -1;
    const L = arr('history')
      .filter((r) => (!e || r.entity === e) && (!w || (r.user_name || '').toLowerCase().includes(w)))
      .sort((a, b) => (String(a[sort.key] || '') < String(b[sort.key] || '') ? -1 : String(a[sort.key] || '') > String(b[sort.key] || '') ? 1 : 0) * dir);
    q('#headHost').innerHTML = pageHeader({ iconName: 'history', title: 'سجل العمليات', subtitle: 'من فعل ماذا ومتى', countHtml: badge(`${L.length} عملية`, 'slate') });
    renderDataList(q('#listHost'), {
      items: L,
      columns: COLUMNS,
      getId: (r, i) => r.id ?? String(i),
      sort,
      cardHeader: (r) => { const [l, t] = ACT[r.action] || [r.action, 'slate']; return { title: esc(r.user_name || '—'), subtitle: fmtDateTime(r.created_at), badge: badge(l, t) }; },
      empty: { iconName: 'history', title: 'لا توجد عمليات مطابقة' },
    });
  };
  q('#listHost').onclick = (e) => { const sbBtn = e.target.closest('[data-sort]'); if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); } };
  q('#ent').onchange = render; q('#who').oninput = render;
  const show = async () => { await load(); render(); };
  q('#reload').onclick = () => show().catch((e) => toast(e.message, 'err'));
  return { show };
}

/* ───────────────────────── shell ───────────────────────── */
const TABS = [
  { id: 'dashboard', icon: 'pie-chart', label: 'إحصائيات عامة', mount: dashboard },
  { id: 'members', icon: 'users', label: 'المنخرطون', mount: members },
  { id: 'donations', icon: 'heart-handshake', label: 'التبرعات', mount: donations },
  { id: 'expenses', icon: 'arrow-left-right', label: 'المصاريف', mount: expenses },
  { id: 'activities', icon: 'megaphone', label: 'الأنشطة', mount: community },
  { id: 'history', icon: 'history', label: 'سجل العمليات', mount: audit },
];

export async function mountPortal() {
  try { await load(); } catch (e) { $('panels').innerHTML = errorState(e.message || 'تعذر تحميل البيانات'); return toast(e.message, 'err'); }
  const visible = TABS.filter((t) => data.access?.[t.id]);
  if (!visible.length) { $('panels').innerHTML = emptyState({ iconName: 'lock', title: 'لا توجد أقسام متاحة للمنخرطين حالياً.' }); return; }

  $('panels').innerHTML = visible.map((t) => `<section id="panel-${t.id}" class="hidden"></section>`).join('')
    + `<button type="button" id="chpw" class="btn btn-secondary mt-6">${icon('key-round', 'w-4 h-4')}<span>تغيير كلمة المرور</span></button>`;

  const mounted = {};
  const nav = mountNav(visible, (id) => show(id));
  async function show(id) {
    nav.setActive(id);
    visible.forEach((t) => $('panel-' + t.id).classList.toggle('hidden', t.id !== id));
    try {
      mounted[id] ??= visible.find((t) => t.id === id).mount($('panel-' + id));
      await mounted[id].show();
    } catch (e) { console.error(e); toast(e.message || 'حدث خطأ', 'err'); }
    history.replaceState(null, '', '#' + id);
  }
  $('chpw').onclick = async () => {
    const password = prompt('كلمة المرور الجديدة (8 أحرف على الأقل)');
    if (!password) return;
    if (password.length < 8) return toast('8 أحرف على الأقل', 'err');
    const { error: e } = await sb.auth.updateUser({ password });
    toast(e ? e.message : 'تم التغيير', e ? 'err' : undefined);
  };
  show((visible.find((t) => '#' + t.id === location.hash) || visible[0]).id);
}
