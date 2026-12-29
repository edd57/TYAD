import { sb } from '../supabase.js';
import { esc, toast, fmtDate, fmtDateTime, upload, normalizePhone, dateOnly, busy, waNum, attachLink } from '../ui.js';
import { store, loadMembers, loadPayments, pending, code, expiryOf, isExpired } from './store.js';
import { mountYearBar, getYears, registerYears, yearsLabel, yearsFile, yearsShort } from './years.js';
import { memberScope, addYear, countExpired, activeMembersNow } from './scope.js';
import { POSITIONS } from './permissions.js';
import { modal } from './modal.js';
import { accountModal } from './account.js';
import { showReceipt, showCard, regenerate } from './documents.js';
import { exportXlsx, exportPdf } from './export.js';
import { icon, brandIcon, badge, actBtn, toolBtn, pageHeader, statCards, toolbar, renderDataList, detailModal, loadingState, errorState } from './ds.js';

const FIELDS = ['full_name', 'cin', 'phone', 'birth_info', 'title', 'address', 'join_date', 'fee', 'paid', 'paid_at', 'expires_at', 'board_position', 'pay_method', 'transfer_to', 'transfer_how', 'transfer_date', 'transfer_details'];

const PAY_LABEL = { cash: 'نقداً', bank: 'تحويل بنكي', member: 'تحويل إلى عضو' };
const TRANSFER_HOW = ['تطبيق بنكي (إلى حسابه الشخصي)', 'وكالة تحويل (Wafacash / Cash Plus / …)', 'تحويل عبر الهاتف (Orange Money / M-Wallet / …)', 'أخرى'];
const isPdf = (u) => /\.pdf($|\?)/i.test(u || '');
const dt = (v) => (!v ? '' : /^\d{4}-\d{2}-\d{2}/.test(v) ? fmtDate(v.slice(0, 10)) : esc(v));

function memberBadge(r) {
  if (r.status === 'expired' || (r.status === 'paid' && r.expiredNow)) return badge('منتهية', 'red');
  if (r.status === 'paid') return badge('مؤدى', 'green');
  return badge('غير مؤدى', 'orange');
}

function avatarHtml(m, size = 'w-9 h-9', extra = '') {
  return `<div class="${size} rounded-full bg-blue-50 border border-blue-100 overflow-hidden flex items-center justify-center font-black text-tyadBlue text-xs shrink-0 ${extra}">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc((m.full_name || '?')[0])}</div>`;
}

export function mount(el, ctx) {
  const canApprove = ctx.can('requests.approve') || ctx.can('payments.mark');

  el.innerHTML = `
  <div class="space-y-4">
    <div id="headHost"></div>
    <div id="kpis" class="grid grid-cols-2 lg:grid-cols-5 gap-3"></div>
    <div id="pendingBox" class="hidden space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="font-black text-tyadDark text-sm sm:text-base flex items-center gap-2">
          ${icon('inbox', 'w-4 h-4 text-tyadOrange')}
          <span>طلبات الانخراط الجديدة</span>
          <span id="pendingCnt" class="bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full"></span>
        </h3>
      </div>
      <div id="pendingList" class="grid gap-3 md:grid-cols-2"></div>
    </div>
    ${toolbar({
      yearBarId: 'yearBar',
      searchId: 'q',
      searchPlaceholder: 'بحث بالاسم، الرقم، البطاقة الوطنية، الهاتف...',
      filtersHtml: `
        <select id="fPaid" class="inp lg:!w-auto">
          <option value="">كل الحالات</option>
          <option value="1">مؤدى</option>
          <option value="0">غير مؤدى أو منتهي</option>
          <option value="p">في انتظار الأداء</option>
          <option value="x">إنخراط منتهي</option>
        </select>
        <select id="fTitle" class="inp lg:!w-auto">
          <option value="">كل الصفات</option>
          <option>منخرط</option>
          <option>عضو</option>
          <option>عضو شرفي</option>
        </select>
        <select id="sortSel" class="inp lg:!w-auto">
          <option value="pay_date:desc">الأحدث أداءً أولاً</option>
          <option value="pay_date:asc">الأقدم أداءً أولاً</option>
          <option value="full_name:asc">الاسم (أ ← ي)</option>
          <option value="member_no:asc">رقم الانخراط (تصاعدي)</option>
          <option value="member_no:desc">رقم الانخراط (تنازلي)</option>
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
  const yearBar = mountYearBar(q('#yearBar'), () => loaded && render());

  let loaded = false;
  let scoped = [], info = new Map(), periodIncome = 0;
  let sort = { key: 'pay_date', dir: 'desc' };

  const computeScoped = () => {
    const all = memberScope(store.members, store.payments, getYears());
    scoped = all.filter((r) => !r.superseded);
    periodIncome = all.reduce((s, r) => s + r.amount, 0);
    info = new Map(scoped.map((r) => [r.m.id, r]));
  };

  const payDateOf = (r) => (r.status === 'paid' ? r.pay?.paid_at : r.status === 'expired' ? expiryOf(r.m) : r.m.created_at) || '';
  const expiryDateOf = (r) => (r.status === 'pending' ? '' : (r.pay && ((r.pay.paid_at === r.m.paid_at && r.m.expires_at) || r.pay.expires_at || addYear(r.pay.paid_at))) || expiryOf(r.m));

  function filteredRows() {
    const t = q('#q').value.trim().toLowerCase();
    const p = q('#fPaid').value;
    const ti = q('#fTitle').value;
    const dir = sort.dir === 'asc' ? 1 : -1;
    const rank = { paid: 0, expired: 1, pending: 2 };

    const getSortVal = (r, key) => {
      if (key === 'full_name') return r.m.full_name || '';
      if (key === 'member_no') return Number(r.m.member_no || 0);
      if (key === 'cin') return r.m.cin || '';
      if (key === 'phone') return r.m.phone || '';
      if (key === 'title') return r.m.title || '';
      if (key === 'board_position') return r.m.board_position || '';
      if (key === 'join_date') return r.m.join_date || r.m.created_at || '';
      if (key === 'status') return rank[r.status] ?? 9;
      if (key === 'expiry_date') return expiryDateOf(r) || '';
      if (key === 'amount') return Number(r.amount || 0);
      return payDateOf(r);
    };

    return scoped
      .filter((r) => (!t || [r.m.full_name, code(r.m), r.m.cin, r.m.phone, r.m.board_position].join(' ').toLowerCase().includes(t))
        && (p === '' || (p === '1' ? r.status === 'paid' : p === '0' ? (r.status !== 'paid' || r.expiredNow) : p === 'x' ? r.expiredNow : r.status === 'pending'))
        && (!ti || r.m.title === ti))
      .sort((a, b) => {
        if (sort.key === 'pay_date' && rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
        const va = getSortVal(a, sort.key), vb = getSortVal(b, sort.key);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        if (sort.key === 'full_name') return String(va).localeCompare(String(vb), 'ar') * dir;
        if (va < vb) return -1 * dir;
        if (va > vb) return 1 * dir;
        return ((a.m.member_no || 0) - (b.m.member_no || 0)) * dir;
      });
  }

  const filtered = () => filteredRows().map((r) => r.m);

  // One canonical column definition shared by BOTH desktop table and mobile cards.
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
    {
      key: 'member_no', label: 'رقم الانخراط', sortKey: 'member_no', nowrap: true,
      render: (r) => `<span class="font-mono text-xs font-bold text-slate-600" dir="ltr">${code(r.m)}</span>`,
    },
    {
      key: 'cin', label: 'CIN', sortKey: 'cin', nowrap: true,
      render: (r) => r.m.cin ? `<span class="font-mono text-xs text-slate-700" dir="ltr">${esc(r.m.cin)}</span>` : '<span class="text-slate-300">—</span>',
    },
    {
      key: 'phone', label: 'الهاتف', sortKey: 'phone', nowrap: true,
      render: (r) => r.m.phone ? `<span class="font-mono text-xs text-slate-700" dir="ltr">${esc(r.m.phone)}</span>` : '<span class="text-slate-300">—</span>',
    },
    {
      key: 'title', label: 'الصفة', sortKey: 'title', nowrap: true,
      render: (r) => badge(r.m.title || '—', 'green'),
    },
    {
      key: 'board_position', label: 'المنصب', sortKey: 'board_position', nowrap: true,
      render: (r) => r.m.board_position ? badge(r.m.board_position, 'blue', 'star') : '<span class="text-slate-300">—</span>',
    },
    {
      key: 'join_date', label: 'تاريخ الانخراط', sortKey: 'join_date', nowrap: true,
      render: (r) => `<span class="text-xs text-slate-600">${dt(r.m.join_date || r.m.created_at) || '—'}</span>`,
    },
    {
      key: 'status', label: 'حالة الأداء', sortKey: 'status', nowrap: true, hideOnCard: true,
      render: (r) => memberBadge(r),
    },
    {
      key: 'pay_date', label: 'تاريخ الأداء', sortKey: 'pay_date', nowrap: true,
      render: (r) => r.pay?.paid_at ? `<span class="text-xs text-slate-600">${fmtDate(r.pay.paid_at)}</span>` : '<span class="text-slate-300">—</span>',
    },
    {
      key: 'expiry_date', label: 'تاريخ الانتهاء', sortKey: 'expiry_date', nowrap: true,
      render: (r) => { const d = expiryDateOf(r); return d ? `<span class="text-xs ${r.expiredNow ? 'text-red-600 font-bold' : 'text-slate-600'}">${fmtDate(d)}</span>` : '<span class="text-slate-300">—</span>'; },
    },
    {
      key: 'amount', label: 'المبلغ', sortKey: 'amount', nowrap: true,
      render: (r) => r.amount ? `<span class="font-black text-tyadGreen text-xs">${r.amount} د.م</span>` : '<span class="text-slate-300">—</span>',
    },
  ];

  function renderActions(r, mode) {
    const m = r.m;
    if (mode === 'table') {
      return `<div class="inline-flex items-center gap-1">
        ${actBtn('view', { attrs: `data-act="view" data-mid="${m.id}"` })}
        ${ctx.can('members.edit') ? actBtn('edit', { attrs: `data-act="edit" data-mid="${m.id}"` }) : ''}
        ${actBtn('receipt', { attrs: `data-act="receipt" data-mid="${m.id}"`, dim: !m.paid })}
        <button type="button" data-menu="${m.id}" aria-label="المزيد من الإجراءات" title="المزيد" class="ds-icon-btn bg-slate-100 text-slate-600 hover:bg-slate-200">${icon('more-vertical', 'w-4 h-4')}</button>
      </div>`;
    }
    return `
      ${actBtn('view', { attrs: `data-act="view" data-mid="${m.id}"`, iconOnly: false, cls: 'flex-1' })}
      ${ctx.can('members.edit') ? actBtn('edit', { attrs: `data-act="edit" data-mid="${m.id}"`, iconOnly: false, cls: 'flex-1' }) : ''}
      ${actBtn('receipt', { attrs: `data-act="receipt" data-mid="${m.id}"`, dim: !m.paid })}
      ${actBtn('card', { attrs: `data-act="card" data-mid="${m.id}"`, dim: !m.paid })}
      <button type="button" data-menu="${m.id}" aria-label="المزيد من الإجراءات" title="المزيد" class="ds-icon-btn bg-slate-100 text-slate-600 hover:bg-slate-200">${icon('more-vertical', 'w-4 h-4')}</button>
    `;
  }

  function render() {
    computeScoped();
    const cnt = (st) => scoped.filter((r) => r.status === st).length, pend = pending();

    q('#headHost').innerHTML = pageHeader({
      iconName: 'users',
      title: 'المنخرطون',
      subtitle: `لائحة المنخرطين وطلبات الانخراط — الفترة: ${yearsLabel()}`,
      countHtml: badge(`${scoped.length} سجل`, 'blue'),
      actionsHtml: ctx.can('members.edit') ? toolBtn('add', { id: 'addBtn', label: 'إضافة منخرط' }) : '',
    });
    q('#addBtn')?.addEventListener('click', () => openEditor());

    q('#kpis').innerHTML = statCards([
      { label: 'إجمالي الإنخراطات', value: scoped.length, icon: 'users', tone: 'dark' },
      { label: 'إنخراط نشيط', value: activeMembersNow(store.members), icon: 'user-check', tone: 'green' },
      { label: 'في انتظار الأداء', value: cnt('pending') + pend.length, icon: 'hourglass', tone: 'orange' },
      { label: 'إنخراط منتهي', value: countExpired(scoped), icon: 'user-x', tone: 'red' },
      { label: 'مداخيل الإنخراط', value: periodIncome + ' د.م', icon: 'coins', tone: 'indigo' },
    ]);

    const showPend = canApprove && pend.length > 0;
    q('#pendingBox').classList.toggle('hidden', !showPend);
    if (showPend) {
      q('#pendingCnt').textContent = pend.length;
      q('#pendingList').innerHTML = pend.map((m) => `
        <article class="card !p-4 space-y-3 border-orange-200 bg-orange-50/20" data-req-id="${m.id}">
          <div class="flex gap-3">
            <div class="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 text-slate-400">
              ${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : icon('user', 'w-5 h-5')}
            </div>
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="flex items-start justify-between gap-2">
                <p class="font-black text-tyadDark text-sm truncate">${esc(m.full_name)}</p>
                ${badge('طلب جديد', 'orange')}
              </div>
              <p class="text-xs text-slate-500 font-mono" dir="ltr">${esc(m.cin || '—')} • ${esc(m.phone || '—')}</p>
              <p class="text-xs font-bold text-slate-600 flex flex-wrap items-center gap-1.5 pt-0.5">
                ${m.pay_method === 'member'
                  ? `<span class="inline-flex items-center gap-1 text-tyadOrange">${icon('hand-coins', 'w-3.5 h-3.5')} تحويل إلى عضو</span>`
                  : m.pay_method === 'bank'
                  ? `<span class="inline-flex items-center gap-1 text-tyadBlue">${icon('building-2', 'w-3.5 h-3.5')} تحويل بنكي</span>`
                  : `<span class="inline-flex items-center gap-1 text-tyadGreen">${icon('banknote', 'w-3.5 h-3.5')} نقداً</span>`}
                ${m.receipt_url ? (isPdf(m.receipt_url)
                  ? `<a href="${esc(m.receipt_url)}" target="_blank" rel="noopener" class="text-tyadBlue underline">عرض الإثبات (PDF)</a>`
                  : `<a href="#" data-zoom="${esc(m.receipt_url)}" class="text-tyadBlue underline">${m.pay_method === 'member' ? 'عرض إثبات التحويل' : 'عرض الوصل'}</a>`) : ''}
              </p>
              ${m.pay_method === 'member' ? `<div class="text-[11px] text-slate-600 bg-orange-50 border border-orange-100 rounded-lg px-2.5 py-1.5 mt-1 space-y-0.5">
                <p><b>المستلم:</b> ${esc(m.transfer_to)}</p>
                <p><b>الطريقة:</b> ${esc(m.transfer_how)} • ${fmtDate(m.transfer_date)}</p>
                ${m.transfer_details ? `<p><b>تفاصيل:</b> ${esc(m.transfer_details)}</p>` : ''}
              </div>` : ''}
              <p class="text-[10px] text-slate-400 pt-0.5">${fmtDateTime(m.created_at)}</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 pt-2 border-t border-orange-100">
            <button type="button" data-s="approved" data-paid="1" class="btn flex-1 bg-tyadGreen hover:bg-green-700 text-white text-xs min-h-[44px] lg:min-h-0">${icon('check-check', 'w-4 h-4')}<span>قبول + مؤدى</span></button>
            <button type="button" data-s="approved" data-paid="0" class="btn flex-1 bg-tyadBlue hover:bg-tyadDark text-white text-xs min-h-[44px] lg:min-h-0">${icon('check', 'w-4 h-4')}<span>قبول</span></button>
            <button type="button" data-s="rejected" data-paid="0" class="btn bg-red-50 hover:bg-red-100 text-red-600 text-xs min-h-[44px] lg:min-h-0">${icon('ban', 'w-4 h-4')}<span>رفض</span></button>
          </div>
        </article>`).join('');
    }

    const L = filteredRows();
    const gk = (r) => (r.status === 'paid' ? r.pay.paid_at.slice(0, 4) : r.status === 'expired' ? 'x' : '');
    const gl = (k, c) => `${k === 'x' ? 'إنخراط منتهي' : k ? 'عضوية سنة ' + k : 'في انتظار الأداء'} (${c})`;

    renderDataList(q('#listHost'), {
      items: L,
      columns: COLUMNS,
      getId: (r) => r.m.id,
      sort,
      clickable: true,
      groupKey: sort.key === 'pay_date' ? gk : null,
      groupLabel: gl,
      renderActions,
      cardHeader: (r) => ({
        avatar: avatarHtml(r.m, 'w-11 h-11'),
        title: esc(r.m.full_name),
        subtitle: `<span class="font-mono" dir="ltr">${code(r.m)}</span>${r.m.board_position ? ` • ${esc(r.m.board_position)}` : ''}`,
        badge: memberBadge(r),
      }),
      empty: {
        iconName: 'users',
        title: 'لا توجد نتائج مطابقة',
        hint: 'جرّب تغيير كلمات البحث أو اختيار سنوات أخرى من حقل «الفترة المعروضة».',
      },
    });
  }

  async function reload() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل لائحة المنخرطين...');
    try {
      await Promise.all([loadMembers(), loadPayments()]);
      registerYears([...store.members.flatMap((m) => [m.join_date, m.created_at]), ...store.payments.map((p) => p.paid_at)]);
      loaded = true;
      yearBar.refresh();
      render();
      ctx.refreshBadges();
    } catch (e) {
      console.error(e);
      q('#listHost').innerHTML = errorState(e.message || 'تعذر تحميل المنخرطين', 'data-retry');
      toast(e.message || 'حدث خطأ', 'err');
    }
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
      <p class="text-[11px] text-slate-500 mt-2 flex items-center gap-1">${icon('info', 'w-3.5 h-3.5')}<span>عند الحفظ لمنخرط مؤدٍّ تُنشأ البطاقة والوصل من جديد بالبيانات المحدثة.</span></p>
      <button id="save" class="btn btn-add w-full mt-3">حفظ</button>`);

    const g = (k) => f.querySelector(`[name=${k}]`);
    FIELDS.forEach((k) => { const x = g(k); if (x) x.value = String(m[k] ?? ''); });
    g('paid').value = String(!!m.paid);
    const how = g('transfer_how'); if (m.transfer_how && ![...how.options].some((o) => o.value === m.transfer_how)) how.add(new Option(m.transfer_how, m.transfer_how)); how.value = m.transfer_how || '';
    g('pay_method').value = m.pay_method || 'cash';
    const syncT = () => f.querySelector('#tBox').classList.toggle('hidden', g('pay_method').value !== 'member');
    g('pay_method').onchange = syncT; syncT();
    g('phone').onblur = () => (g('phone').value = normalizePhone(g('phone').value));
    const autoExpiry = () => { g('expires_at').value = g('paid').value === 'true' && g('paid_at').value ? addYear(g('paid_at').value) : ''; };
    g('paid_at').onchange = autoExpiry;
    g('paid').onchange = autoExpiry;
    f.querySelector('#save').onclick = async () => {
      const r = {}; FIELDS.forEach((k) => (r[k] = g(k).value.trim() || null));
      r.pay_method = r.pay_method || 'cash';
      r.phone = r.phone ? normalizePhone(r.phone) : null; r.paid = r.paid === 'true'; r.fee = Number(r.fee || 0);
      r.paid_at = r.paid ? r.paid_at : null;
      r.expires_at = r.paid ? r.expires_at : null;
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

  // Floating action dropdown
  let menuEl = null;
  const closeMenu = () => { menuEl?.remove(); menuEl = null; };
  const menuItems = (m) => [
    { act: 'view', ico: 'eye', label: 'عرض التفاصيل', cls: 'text-slate-700' },
    { act: 'receipt', ico: 'receipt', label: 'الوصل', cls: 'text-tyadBlue', dim: !m.paid },
    { act: 'card', ico: 'id-card', label: 'البطاقة', cls: 'text-tyadGreen', dim: !m.paid },
    ctx.can('payments.mark') && !isExpired(m) && { act: 'pay', ico: 'coins', label: m.paid ? 'إلغاء الأداء' : 'تسجيل الأداء', cls: 'text-amber-700' },
    ctx.can('members.edit') && { act: 'edit', ico: 'square-pen', label: 'تعديل', cls: 'text-tyadBlue' },
    ['president', 'site_admin'].includes(ctx.me.role) && { act: 'account', ico: 'key-round', label: 'الحساب', cls: 'text-indigo-600' },
    ctx.can('members.delete') && { act: 'del', ico: 'trash-2', label: 'حذف', cls: 'text-red-600', sep: true },
  ].filter(Boolean);

  function openMenu(btn, id) {
    closeMenu();
    const m = store.members.find((x) => x.id === id); if (!m) return;
    menuEl = document.createElement('div'); menuEl._id = id;
    menuEl.className = 'fixed z-[60] bg-white rounded-xl shadow-2xl border border-slate-200 py-1 min-w-[11rem] text-sm';
    menuEl.innerHTML = menuItems(m).map((i) => `<button type="button" data-act="${i.act}" class="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-right font-bold hover:bg-slate-50 ${i.cls} ${i.dim ? 'opacity-45' : ''} ${i.sep ? 'border-t border-slate-100' : ''}">${icon(i.ico, 'w-4 h-4')}<span>${i.label}</span></button>`).join('');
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

  q('#listHost').onclick = (e) => {
    if (e.target.closest('[data-retry]')) return reload();
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) {
      const k = sbBtn.dataset.sort;
      sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' };
      render();
      return;
    }
    const mb = e.target.closest('[data-menu]');
    if (mb) { const id = mb.dataset.menu; return menuEl?._id === id ? closeMenu() : openMenu(mb, id); }
    const ab = e.target.closest('[data-act][data-mid]');
    if (ab) { closeMenu(); return runAct(ab.dataset.act, ab.dataset.mid); }
    const row = e.target.closest('[data-row][data-id]');
    if (row && !e.target.closest('[data-no-row]')) { closeMenu(); openDetails(row.dataset.id); }
  };

  function openDetails(id) {
    const m = store.members.find((x) => x.id === id); if (!m) return;
    const pays = store.payments.filter((p) => p.member_id === id).sort((a, b) => (a.paid_at < b.paid_at ? 1 : -1));
    const stBadge = !m.paid ? badge('غير مؤدى', 'orange') : isExpired(m) ? badge('منتهية', 'red') : badge('مؤدى', 'green');
    const phone = m.phone ? `<span dir="ltr" class="inline-block font-mono">${esc(m.phone)}</span> <a href="tel:${esc(m.phone)}" class="text-tyadBlue mx-1 inline-flex align-middle" title="اتصال" aria-label="اتصال">${icon('phone', 'w-4 h-4')}</a><a href="https://wa.me/${waNum(m.phone)}" target="_blank" rel="noopener" class="text-tyadGreen inline-flex align-middle" title="واتساب" aria-label="واتساب">${brandIcon('fa-whatsapp', 'text-base')}</a>` : '';
    const proof = m.receipt_url ? (isPdf(m.receipt_url) ? attachLink(m.receipt_url, 'عرض الإثبات (PDF)') : `<img src="${esc(m.receipt_url)}" data-zoom="${esc(m.receipt_url)}" class="max-h-48 rounded-lg border border-slate-200 cursor-zoom-in" alt="">`) : '';
    const proofLbl = m.pay_method === 'member' ? 'إثبات التحويل' : m.pay_method === 'bank' ? 'وصل التحويل البنكي' : 'وصل الأداء';
    const history = pays.length ? `<div class="space-y-1 mt-1">${pays.map((p) => `<div class="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-2.5 py-1.5"><span>${fmtDate(p.paid_at)} <span class="text-slate-400">← ${fmtDate(p.expires_at || addYear(p.paid_at))}</span></span><b class="text-tyadGreen">${Number(p.amount || 0)} د.م</b></div>`).join('')}</div>` : '';

    const { el: dEl, close } = detailModal({
      avatar: `<div class="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 overflow-hidden flex items-center justify-center font-black text-2xl text-tyadBlue shrink-0 ${m.photo_url ? 'cursor-zoom-in' : ''}" ${m.photo_url ? `data-zoom="${esc(m.photo_url)}"` : ''}>${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc(m.full_name[0])}</div>`,
      title: esc(m.full_name),
      subtitle: `<span class="font-mono" dir="ltr">${code(m)}</span>`,
      badges: `${stBadge}${badge(m.title, 'slate')}${m.board_position ? badge(m.board_position, 'blue', 'star') : ''}`,
      sections: [
        {
          title: 'البيانات الشخصية', icon: 'user',
          fields: [
            ['البطاقة الوطنية', m.cin ? `<span dir="ltr" class="inline-block font-mono">${esc(m.cin)}</span>` : ''],
            ['الهاتف', phone],
            ['تاريخ الازدياد', dt(m.birth_info)],
            ['المهنة', esc(m.job || '')],
            ['العنوان', esc(m.address || ''), true],
          ],
        },
        {
          title: 'العضوية', icon: 'id-card',
          fields: [
            ['الصفة', esc(m.title)],
            ['المنصب في المكتب', esc(m.board_position || '')],
            ['تاريخ الانخراط', dt(m.join_date)],
            ['تاريخ تقديم الطلب', fmtDateTime(m.created_at)],
          ],
        },
        {
          title: 'الأداء', icon: 'coins',
          fields: [
            ['الحالة', stBadge],
            ['واجب الانخراط', m.fee != null ? Number(m.fee) + ' د.م' : ''],
            ['تاريخ الأداء', dt(m.paid_at)],
            ['تاريخ الانتهاء', m.paid ? fmtDate(expiryOf(m)) : ''],
            ['مجموع ما أدّاه', Number(m.fees_total || 0) ? Number(m.fees_total) + ' د.م' : ''],
            ...(history ? [['سجل الأداءات', history, true]] : []),
          ],
        },
        {
          title: 'طريقة الأداء والإثبات', icon: 'receipt',
          fields: [
            ['الطريقة', esc(PAY_LABEL[m.pay_method] || m.pay_method || '')],
            [proofLbl, proof],
            ...(m.pay_method === 'member' ? [
              ['المستلم', esc(m.transfer_to || '')],
              ['كيف تم التحويل', esc(m.transfer_how || '')],
              ['تاريخ التحويل', dt(m.transfer_date)],
              ['تفاصيل', esc(m.transfer_details || '')],
            ] : []),
          ],
        },
        {
          title: 'الوثائق', icon: 'file-text',
          fields: [
            ['الوصل والبطاقة', `<div class="flex flex-wrap gap-2 mt-1">${actBtn('receipt', { attrs: 'data-doc="receipt"', iconOnly: false, dim: !m.paid })}${actBtn('card', { attrs: 'data-doc="card"', iconOnly: false, dim: !m.paid })}</div>`, true],
          ],
        },
      ],
      footerHtml: `${ctx.can('members.edit') ? `<button type="button" data-edit class="btn btn-add flex-1">${icon('square-pen', 'w-4 h-4')}<span>تعديل</span></button>` : ''}<button type="button" data-close class="btn btn-secondary ${ctx.can('members.edit') ? '' : 'flex-1'}">إغلاق</button>`,
    });

    dEl.onclick = (e) => {
      const z = e.target.closest('[data-zoom]'); if (z) { e.preventDefault(); return modal(`<img src="${esc(z.dataset.zoom)}" class="w-full rounded-xl" alt="">`, 'max-w-2xl'); }
      const d = e.target.closest('[data-doc]'); if (d) return d.dataset.doc === 'card' ? showCard(m) : showReceipt(m);
      if (e.target.closest('[data-edit]')) { close(); openEditor(id, () => openDetails(id)); }
    };
  }

  ['#q', '#fPaid', '#fTitle'].forEach((s) => (q(s).oninput = render));
  q('#sortSel').onchange = () => {
    const [k, d] = q('#sortSel').value.split(':');
    sort = { key: k, dir: d };
    render();
  };

  const spec = () => {
    const L = filtered();
    const total = periodIncome, lbl = yearsLabel();
    return {
      category: 'members', archiveTitle: 'لائحة المنخرطين — ' + yearsShort(), title: 'لائحة المنخرطين — ' + lbl, sheet: 'المنخرطون', filename: 'members-' + yearsFile(),
      rows: L, footer: `مجموع واجبات الانخراط المؤداة (${lbl}): ${total} د.م`,
      columns: [
        { h: 'الرقم', v: (m) => code(m) }, { h: 'الاسم', v: (m) => m.full_name }, { h: 'البطاقة الوطنية', v: (m) => m.cin },
        { h: 'الهاتف', v: (m) => m.phone }, { h: 'الصفة', v: (m) => m.title }, { h: 'المنصب', v: (m) => m.board_position || '' }, { h: 'العنوان', v: (m) => m.address, pdf: false },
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
