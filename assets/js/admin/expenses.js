import { sb } from '../supabase.js';
import { esc, toast, fmtDate, upload, busy, attachLink, toDateInput, fromDateInput, fmtStamp } from '../ui.js';
import { exportXlsx, exportPdf } from './export.js';
import { modal } from './modal.js';
import { showExpenseReport, regenExpenseReport } from './statements.js';
import { mountYearBar, inYears, registerYears, yearsLabel, yearsFile, yearsShort } from './years.js';
import { icon, badge, actBtn, toolBtn, pageHeader, statCards, toolbar, renderDataList, detailModal, loadingState, errorState } from './ds.js';

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="grid grid-cols-2 lg:grid-cols-3 gap-3" id="stats"></div>
    ${toolbar({
      yearBarId: 'yearBar',
      searchId: 's',
      searchPlaceholder: 'بحث في سبب الصرف / المنفذ / التفاصيل...',
      actionsHtml: `
        ${toolBtn('xlsx', { id: 'xlsx' })}
        ${toolBtn('pdf', { id: 'pdf' })}
      `,
    })}
    <div id="listHost">${loadingState('جارٍ تحميل سجل المصاريف...')}</div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let rows = [], loaded = false, sort = { key: 'spent_at', dir: 'desc' };
  const yearBar = mountYearBar(q('#yearBar'), () => loaded && render());
  const inFrame = () => rows.filter((r) => inYears(r.spent_at));

  const filtered = () => {
    const t = q('#s').value.trim().toLowerCase(), dir = sort.dir === 'asc' ? 1 : -1;
    const val = (r, k) => {
      if (k === 'amount') return Number(r.amount || 0);
      if (k === 'purpose') return r.purpose || '';
      if (k === 'spent_by') return r.spent_by || '';
      return r.spent_at || '';
    };
    return inFrame()
      .filter((r) => !t || [r.purpose, r.spent_by, r.details].join(' ').toLowerCase().includes(t))
      .sort((a, b) => {
        const va = val(a, sort.key), vb = val(b, sort.key);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        if (va < vb) return -1 * dir;
        if (va > vb) return 1 * dir;
        return 0;
      });
  };

  const COLUMNS = [
    { key: 'spent_at', label: 'التاريخ', sortKey: 'spent_at', nowrap: true, render: (r) => `<span class="text-xs text-slate-500">${fmtDate(r.spent_at)}</span>` },
    { key: 'amount', label: 'المبلغ', sortKey: 'amount', nowrap: true, hideOnCard: true, render: (r) => `<b class="text-tyadOrange">${Number(r.amount)} د.م</b>` },
    { key: 'purpose', label: 'صُرف في', sortKey: 'purpose', hideOnCard: true, render: (r) => `<span class="font-bold text-tyadDark">${esc(r.purpose)}</span>` },
    { key: 'spent_by', label: 'المنفذ', sortKey: 'spent_by', nowrap: true, render: (r) => `<span class="text-xs font-bold text-slate-700">${esc(r.spent_by || '—')}</span>` },
    { key: 'receipt', label: 'الإثبات', render: (r) => attachLink(r.receipt_url) },
  ];

  const renderActions = () => `<div class="inline-flex flex-wrap items-center gap-1 w-full lg:w-auto">
    ${actBtn('pdf', { attrs: 'data-report', title: 'تقرير المصروف (PDF)', iconOnly: false })}
    ${actBtn('edit', { attrs: 'data-edit' })}
    ${actBtn('delete', { attrs: 'data-del' })}
  </div>`;

  function render() {
    const now = new Date(), frame = inFrame();
    const month = frame.filter((r) => { const d = new Date(r.spent_at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    const sum = (a) => a.reduce((s, r) => s + Number(r.amount), 0);

    q('#headHost').innerHTML = pageHeader({
      iconName: 'arrow-left-right',
      title: 'المصاريف',
      subtitle: `سجل نفقات الجمعية وتقارير الصرف — الفترة: ${yearsLabel()}`,
      countHtml: badge(`${frame.length} عملية`, 'orange'),
      actionsHtml: toolBtn('add', { id: 'add', label: 'تسجيل مصروف' }),
    });
    q('#add').onclick = () => editor();

    q('#stats').innerHTML = statCards([
      { label: 'مجموع المصاريف', value: sum(frame) + ' د.م', icon: 'coins', tone: 'orange' },
      { label: 'مصاريف هذا الشهر', value: sum(month) + ' د.م', icon: 'calendar', tone: 'blue' },
      { label: 'عدد العمليات', value: frame.length, icon: 'file-text', tone: 'dark' },
    ]);

    renderDataList(q('#listHost'), {
      items: filtered(),
      columns: COLUMNS,
      sort,
      clickable: true,
      renderActions,
      cardHeader: (r) => ({
        title: esc(r.purpose),
        subtitle: fmtDate(r.spent_at),
        badge: badge(`${Number(r.amount)} د.م`, 'orange'),
      }),
      empty: { iconName: 'arrow-left-right', title: 'لا توجد مصاريف خلال هذه الفترة' },
    });
  }

  function openDetails(r) {
    const { el: dEl, close } = detailModal({
      title: esc(r.purpose),
      subtitle: fmtDate(r.spent_at),
      badges: badge(`${Number(r.amount)} د.م`, 'orange'),
      sections: [
        {
          title: 'تفاصيل المصروف', icon: 'arrow-left-right',
          fields: [
            ['المبلغ', `<b class="text-tyadOrange">${Number(r.amount)} د.م</b>`],
            ['المنفذ', esc(r.spent_by || '')],
            ['التاريخ', fmtDate(r.spent_at)],
            ['الإثبات', attachLink(r.receipt_url)],
            ['التفاصيل', esc(r.details || ''), true],
          ],
        },
      ],
      footerHtml: `
        <button type="button" data-report class="btn btn-pdf">${icon('pdf', 'w-4 h-4')}<span>تقرير المصروف (PDF)</span></button>
        <button type="button" data-edit class="btn btn-add flex-1">${icon('square-pen', 'w-4 h-4')}<span>تعديل</span></button>
        <button type="button" data-close class="btn btn-secondary">إغلاق</button>`,
    });
    dEl.onclick = (e) => {
      if (e.target.closest('[data-report]')) { close(); showExpenseReport(r, show); }
      if (e.target.closest('[data-edit]')) { close(); editor(r.id); }
    };
  }

  async function show() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل سجل المصاريف...');
    const { data, error } = await sb.from('expenses').select('*').order('spent_at', { ascending: false });
    if (error) { q('#listHost').innerHTML = errorState(error.message, 'data-retry'); return toast(error.message, 'err'); }
    rows = data; loaded = true;
    registerYears(rows.map((r) => r.spent_at));
    yearBar.refresh();
    render();
  }
  q('#s').oninput = render;

  function editor(id) {
    const r = rows.find((x) => x.id === id) || { spent_at: new Date().toISOString() };
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${id ? 'تعديل مصروف' : 'تسجيل مصروف'}</h3><div class="space-y-3">
      <div class="grid grid-cols-2 gap-3"><div><label class="lbl">المبلغ المصروف (درهم) *</label><input id="amount" type="number" min="0.01" step="0.01" class="inp" value="${r.amount ?? ''}"></div><div><label class="lbl">التاريخ</label><input id="when" type="date" class="inp" value="${toDateInput(r.spent_at)}"></div></div>
      <div><label class="lbl">ما الذي صُرف عليه؟ *</label><input id="purpose" class="inp" placeholder="مثال: شراء كرات للمباراة" value="${esc(r.purpose || '')}"></div>
      <div><label class="lbl">المنفذ — من قام بهذا الصرف؟ *</label><input id="by" class="inp" placeholder="الاسم الكامل لمن نفّذ العملية" value="${esc(r.spent_by || '')}"></div>
      <div><label class="lbl">إثبات الأداء (صورة أو PDF)</label><input id="file" type="file" accept="image/*,application/pdf" class="text-xs w-full">${r.receipt_url ? `<p class="text-xs mt-1">الحالي: ${attachLink(r.receipt_url)} <span class="text-slate-400">(ملف جديد يستبدله)</span></p>` : ''}</div>
      <div><label class="lbl">التفاصيل</label><textarea id="details" rows="3" class="inp" placeholder="تفاصيل إضافية تظهر في تقرير المصروف">${esc(r.details || '')}</textarea></div>
      <button id="save" class="btn btn-add w-full">حفظ</button></div>`);
    const $$ = (s) => m.querySelector(s);
    $$('#save').onclick = async () => {
      const amount = Number($$('#amount').value), purpose = $$('#purpose').value.trim();
      if (!(amount > 0)) return toast('أدخل مبلغاً صحيحاً', 'err'); if (!purpose) return toast('اذكر ما صُرف عليه', 'err');
      const by = $$('#by').value.trim(); if (!by) return toast('اذكر اسم منفذ العملية', 'err');
      const btn = $$('#save'); busy(btn, true, 'جارٍ الحفظ...');
      try {
        const payload = { amount, purpose, spent_by: by, spent_at: fromDateInput($$('#when').value), details: $$('#details').value.trim() || null, report_url: null, report_img_url: null };
        const f = $$('#file').files[0]; if (f) payload.receipt_url = await upload(f, 'expenses');
        const { data: saved, error } = await (id ? sb.from('expenses').update(payload).eq('id', id) : sb.from('expenses').insert(payload)).select('id').single();
        if (error) throw error; close(); toast('تم الحفظ'); await show();
        await regenExpenseReport(saved.id); show();
      } catch (e) { toast(e.message, 'err'); busy(btn, false); }
    };
  }

  q('#listHost').onclick = async (e) => {
    if (e.target.closest('[data-retry]')) return show();
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); return; }
    const holder = e.target.closest('[data-id]'); if (!holder) return;
    const id = holder.dataset.id, row = rows.find((x) => x.id === id);
    if (e.target.closest('[data-edit]')) return editor(id);
    if (e.target.closest('[data-report]')) return showExpenseReport(row, show);
    if (e.target.closest('[data-del]')) {
      if (!confirm('حذف هذا المصروف؟')) return;
      const { error } = await sb.from('expenses').delete().eq('id', id);
      return error ? toast(error.message, 'err') : show();
    }
    if (e.target.closest('[data-row]') && !e.target.closest('[data-no-row]')) openDetails(row);
  };

  const spec = () => {
    const L = filtered(), total = L.reduce((s, r) => s + Number(r.amount), 0);
    return { category: 'expenses', archiveTitle: 'سجل المصاريف — ' + yearsShort(), title: 'سجل المصاريف — ' + yearsLabel(), sheet: 'المصاريف', filename: 'expenses-' + yearsFile(), rows: L, footer: `مجموع المصاريف (${yearsLabel()}): ${total} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.spent_at) }, { h: 'المبلغ (د.م)', v: (r) => Number(r.amount) }, { h: 'صُرف في', v: (r) => r.purpose }, { h: 'المنفذ', v: (r) => r.spent_by || '' }, { h: 'التفاصيل', v: (r) => r.details || '' },
      { h: 'رابط الإثبات', v: (r) => (r.receipt_url || '').split('?')[0], pdf: false }] };
  };
  const run = (btn, fn) => async () => { busy(btn, true, 'جارٍ التحضير...'); try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); } finally { busy(btn, false); } };
  q('#xlsx').onclick = run(q('#xlsx'), exportXlsx); q('#pdf').onclick = run(q('#pdf'), exportPdf);
  return { show };
}
