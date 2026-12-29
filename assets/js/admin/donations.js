import { sb } from '../supabase.js';
import { esc, toast, fmtDate, waNum, upload, copyText, busy, attachLink, toDateInput, fromDateInput, fmtStamp } from '../ui.js';
import { exportXlsx, exportPdf } from './export.js';
import { modal } from './modal.js';
import { showDonationStatement, regenDonationStatement } from './statements.js';
import { mountYearBar, inYears, registerYears, yearsLabel, yearsFile, yearsShort } from './years.js';
import { icon, brandIcon, badge, actBtn, toolBtn, pageHeader, statCards, toolbar, renderDataList, detailModal, loadingState, errorState } from './ds.js';

const ST = { pending: ['في الانتظار', 'orange'], confirmed: ['مؤكد', 'green'], rejected: ['مرفوض', 'red'] };
export const METHODS = { cash: 'نقداً', bank: 'تحويل بنكي', wire: 'حوالة (Wafacash / …)', cheque: 'شيك', other: 'أخرى' };
const donateUrl = () => location.origin + '/donate';

export function mount(el, ctx) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3" id="stats"></div>
    ${toolbar({
      yearBarId: 'yearBar',
      searchId: 's',
      searchPlaceholder: 'بحث بالاسم / المادة...',
      filtersHtml: `<select id="f" class="inp lg:!w-auto">
        <option value="">كل الحالات</option>
        <option value="pending">في الانتظار</option>
        <option value="confirmed">مؤكدة</option>
        <option value="rejected">مرفوضة</option>
      </select>`,
      actionsHtml: `
        ${toolBtn('xlsx', { id: 'xlsx' })}
        ${toolBtn('pdf', { id: 'pdf' })}
        ${toolBtn('share', { id: 'share', label: 'مشاركة الرابط' })}
      `,
    })}
    <div id="listHost">${loadingState('جارٍ تحميل سجل التبرعات...')}</div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let rows = [], loaded = false, sort = { key: 'donated_at', dir: 'desc' };
  const yearBar = mountYearBar(q('#yearBar'), () => loaded && render());
  const inFrame = () => rows.filter((r) => inYears(r.donated_at));

  const visible = () => {
    const f = q('#f').value, t = q('#s').value.trim().toLowerCase(), dir = sort.dir === 'asc' ? 1 : -1;
    const val = (r, k) => {
      if (k === 'donor') return r.donor_name || r.display_name || '';
      if (k === 'amount') return r.kind === 'money' ? Number(r.amount || 0) : -1;
      if (k === 'method') return METHODS[r.method] || r.method || '';
      if (k === 'status') return r.status || '';
      return r.donated_at || '';
    };
    return inFrame()
      .filter((r) => (!f || r.status === f) && (!t || [r.donor_name, r.display_name, r.item].join(' ').toLowerCase().includes(t)))
      .sort((a, b) => {
        const va = val(a, sort.key), vb = val(b, sort.key);
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        if (va < vb) return -1 * dir;
        if (va > vb) return 1 * dir;
        return 0;
      });
  };

  const COLUMNS = [
    {
      key: 'donated_at', label: 'التاريخ', sortKey: 'donated_at', nowrap: true,
      render: (r) => `<span class="text-xs text-slate-500">${fmtDate(r.donated_at)}</span>`,
    },
    {
      key: 'donor', label: 'المتبرع', sortKey: 'donor', hideOnCard: true,
      render: (r) => `<div>
        <b class="text-tyadDark block">${esc(r.donor_name || r.display_name || '—')}</b>
        <span class="text-[11px] text-slate-400">للعموم: ${esc(r.display_name || 'فاعل خير')}</span>
        ${r.donor_phone ? `<a class="block text-[11px] text-tyadGreen font-mono" dir="ltr" target="_blank" rel="noopener" href="https://wa.me/${waNum(r.donor_phone)}" data-no-row>${esc(r.donor_phone)}</a>` : ''}
      </div>`,
    },
    {
      key: 'donation', label: 'التبرع', sortKey: 'amount',
      render: (r) => r.kind === 'in_kind'
        ? `<div class="flex flex-wrap items-center gap-1.5">${badge('عيني', 'indigo')}<span class="font-bold text-slate-800">${esc(r.item)}</span></div>`
        : `<b class="text-tyadGreen">${Number(r.amount)} د.م</b>`,
    },
    {
      key: 'method', label: 'المصدر', sortKey: 'method', nowrap: true,
      render: (r) => `<span class="text-xs">${METHODS[r.method] || esc(r.method || '—')}</span>`,
    },
    {
      key: 'receipt', label: 'المرفق',
      render: (r) => attachLink(r.receipt_url),
    },
    {
      key: 'status', label: 'الحالة', sortKey: 'status', nowrap: true, hideOnCard: true,
      render: (r) => badge(ST[r.status]?.[0] || r.status, ST[r.status]?.[1] || 'slate'),
    },
  ];

  const renderActions = (r) => `<div class="inline-flex flex-wrap items-center gap-1 w-full lg:w-auto">
    ${r.status === 'confirmed' ? actBtn('pdf', { attrs: 'data-stmt', title: 'بيان التبرع (PDF)', iconOnly: false }) : ''}
    ${r.status !== 'confirmed' ? actBtn('approve', { attrs: 'data-s="confirmed"', title: 'تأكيد التبرع' }) : ''}
    ${r.status === 'pending' ? actBtn('reject', { attrs: 'data-s="rejected"', title: 'رفض التبرع' }) : ''}
    ${actBtn('edit', { attrs: 'data-edit' })}
    ${actBtn('delete', { attrs: 'data-del' })}
  </div>`;

  const spec = () => {
    const L = visible(), total = L.filter((r) => r.status === 'confirmed' && r.kind === 'money').reduce((s, r) => s + Number(r.amount), 0);
    return { category: 'donations', archiveTitle: 'سجل التبرعات — ' + yearsShort(), title: 'سجل التبرعات — ' + yearsLabel(), sheet: 'التبرعات', filename: 'donations-' + yearsFile(), rows: L, footer: `مجموع التبرعات المالية (${yearsLabel()}): ${total} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.donated_at) }, { h: 'المتبرع', v: (r) => r.donor_name || r.display_name || '—' },
      { h: 'النوع', v: (r) => (r.kind === 'in_kind' ? 'عيني' : 'مالي') }, { h: 'المبلغ (د.م)', v: (r) => (r.kind === 'money' ? Number(r.amount) : '') }, { h: 'التبرع العيني', v: (r) => r.item || '' },
      { h: 'المصدر', v: (r) => METHODS[r.method] || r.method || '' }, { h: 'الحالة', v: (r) => ST[r.status][0] }, { h: 'التفاصيل', v: (r) => r.details || '' },
      { h: 'اسم العرض للعموم', v: (r) => r.display_name || 'فاعل خير', pdf: false }, { h: 'الهاتف', v: (r) => r.donor_phone || '', pdf: false }, { h: 'المرفق', v: (r) => (r.receipt_url || '').split('?')[0], pdf: false }] };
  };
  const run = (btn, fn) => async () => { busy(btn, true, 'جارٍ التحضير...'); try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); } finally { busy(btn, false); } };
  q('#xlsx').onclick = run(q('#xlsx'), exportXlsx); q('#pdf').onclick = run(q('#pdf'), exportPdf);

  function render() {
    const frame = inFrame(), conf = frame.filter((r) => r.status === 'confirmed'), money = conf.filter((r) => r.kind === 'money');
    q('#headHost').innerHTML = pageHeader({
      iconName: 'heart-handshake',
      title: 'التبرعات',
      subtitle: `سجل التبرعات المالية والعينية — الفترة: ${yearsLabel()}`,
      countHtml: badge(`${frame.length} عملية`, 'blue'),
      actionsHtml: toolBtn('add', { id: 'add', label: 'تسجيل تبرع' }),
    });
    q('#add').onclick = () => editor();

    q('#stats').innerHTML = statCards([
      { label: 'مجموع التبرعات المالية', value: money.reduce((s, r) => s + Number(r.amount), 0) + ' د.م', icon: 'coins', tone: 'green' },
      { label: 'عدد التبرعات المؤكدة', value: conf.length, icon: 'circle-check', tone: 'blue' },
      { label: 'تبرعات عينية', value: conf.filter((r) => r.kind === 'in_kind').length, icon: 'gift', tone: 'indigo' },
      { label: 'في الانتظار', value: frame.filter((r) => r.status === 'pending').length, icon: 'hourglass', tone: 'orange' },
    ]);

    renderDataList(q('#listHost'), {
      items: visible(),
      columns: COLUMNS,
      sort,
      clickable: true,
      renderActions,
      cardHeader: (r) => ({
        title: esc(r.donor_name || r.display_name || 'فاعل خير'),
        subtitle: `للعموم: ${esc(r.display_name || 'فاعل خير')}`,
        badge: badge(ST[r.status]?.[0] || r.status, ST[r.status]?.[1] || 'slate'),
      }),
      empty: { iconName: 'heart-handshake', title: 'لا توجد تبرعات خلال هذه الفترة' },
    });
  }

  function openDetails(r) {
    const phone = r.donor_phone ? `<span dir="ltr" class="font-mono">${esc(r.donor_phone)}</span> <a href="https://wa.me/${waNum(r.donor_phone)}" target="_blank" rel="noopener" class="text-tyadGreen inline-flex align-middle mr-1" title="واتساب">${brandIcon('fa-whatsapp', 'text-base')}</a>` : '';
    const { el: dEl, close } = detailModal({
      title: esc(r.donor_name || r.display_name || 'فاعل خير'),
      subtitle: fmtDate(r.donated_at),
      badges: `${badge(ST[r.status]?.[0] || r.status, ST[r.status]?.[1] || 'slate')}${badge(r.kind === 'in_kind' ? 'عيني' : 'مالي', r.kind === 'in_kind' ? 'indigo' : 'green')}`,
      sections: [
        {
          title: 'تفاصيل التبرع', icon: 'heart-handshake',
          fields: [
            ['اسم العرض للعموم', esc(r.display_name || 'فاعل خير')],
            ['الهاتف', phone],
            ['القيمة / الوصف', r.kind === 'in_kind' ? esc(r.item) : `<b class="text-tyadGreen">${Number(r.amount)} د.م</b>`],
            ['المصدر', esc(METHODS[r.method] || r.method || '')],
            ['المرفق', attachLink(r.receipt_url)],
            ['تفاصيل إضافية', esc(r.details || ''), true],
          ],
        },
      ],
      footerHtml: `
        ${r.status === 'confirmed' ? `<button type="button" data-stmt class="btn btn-pdf">${icon('pdf', 'w-4 h-4')}<span>بيان التبرع (PDF)</span></button>` : ''}
        <button type="button" data-edit class="btn btn-add flex-1">${icon('square-pen', 'w-4 h-4')}<span>تعديل</span></button>
        <button type="button" data-close class="btn btn-secondary">إغلاق</button>`,
    });
    dEl.onclick = (e) => {
      if (e.target.closest('[data-stmt]')) { close(); showDonationStatement(r, show); }
      if (e.target.closest('[data-edit]')) { close(); editor(r.id); }
    };
  }

  async function show() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل سجل التبرعات...');
    const { data, error } = await sb.from('donations').select('*').order('donated_at', { ascending: false });
    if (error) { q('#listHost').innerHTML = errorState(error.message, 'data-retry'); return toast(error.message, 'err'); }
    rows = data; loaded = true;
    registerYears(rows.map((r) => r.donated_at));
    yearBar.refresh();
    render();
  }
  q('#f').onchange = render; q('#s').oninput = render;

  q('#share').onclick = () => {
    const text = 'ساهم في دعم أنشطة جمعية شباب تسيرة للتنمية عبر صندوق التبرعات:';
    const { el: m } = modal(`<h3 class="font-black text-tyadDark mb-3 flex items-center gap-2">${icon('share-2', 'w-5 h-5 text-tyadBlue')}<span>مشاركة رابط التبرعات</span></h3>
      <div class="flex items-center gap-2 bg-slate-100 rounded-xl p-2"><span dir="ltr" class="flex-1 text-xs font-mono break-all">${esc(donateUrl())}</span><button type="button" data-copy class="btn btn-add text-xs !py-1.5">نسخ</button></div>
      <div class="grid grid-cols-2 gap-2 mt-3"><a target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text + ' ' + donateUrl())}" class="btn bg-tyadGreen text-white">${brandIcon('fa-whatsapp')}<span>واتساب</span></a>
        <button type="button" data-native class="btn btn-secondary">${icon('share-2', 'w-4 h-4')}<span>مشاركة…</span></button></div>`, 'max-w-sm');
    m.querySelector('[data-copy]').onclick = () => copyText(donateUrl());
    m.querySelector('[data-native]').onclick = () => (navigator.share ? navigator.share({ title: 'صندوق التبرعات', text, url: donateUrl() }).catch(() => {}) : copyText(donateUrl()));
  };

  function editor(id) {
    const r = rows.find((x) => x.id === id) || { kind: 'money', method: 'cash', status: 'confirmed', donated_at: new Date().toISOString() };
    const mode = !r.display_name ? 'anon' : r.display_name === r.donor_name ? 'real' : 'alias';
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${id ? 'تعديل التبرع' : 'تسجيل تبرع'}</h3><div class="space-y-3">
      <div class="grid grid-cols-2 gap-2">
        <label class="cursor-pointer"><input type="radio" name="kind" value="money" class="peer sr-only" ${r.kind === 'money' ? 'checked' : ''}><div class="p-2.5 rounded-xl border-2 border-slate-200 peer-checked:border-tyadGreen peer-checked:bg-green-50 text-center text-sm font-bold flex items-center justify-center gap-1.5">${icon('coins', 'w-4 h-4')}<span>مبلغ مالي</span></div></label>
        <label class="cursor-pointer"><input type="radio" name="kind" value="in_kind" class="peer sr-only" ${r.kind === 'in_kind' ? 'checked' : ''}><div class="p-2.5 rounded-xl border-2 border-slate-200 peer-checked:border-indigo-500 peer-checked:bg-indigo-50 text-center text-sm font-bold flex items-center justify-center gap-1.5">${icon('gift', 'w-4 h-4')}<span>تبرع عيني</span></div></label>
      </div>
      <div id="rowAmount"><label class="lbl">المبلغ (درهم) *</label><input id="amount" type="number" min="1" class="inp" value="${r.amount ?? ''}"></div>
      <div id="rowItem" class="hidden"><label class="lbl">وصف التبرع العيني * (مثال: 10 أكياس إسمنت)</label><input id="item" class="inp" value="${esc(r.item || '')}"></div>
      <div class="grid grid-cols-2 gap-3"><div><label class="lbl">اسم المتبرع</label><input id="dname" class="inp" value="${esc(r.donor_name || '')}"></div><div><label class="lbl">هاتف المتبرع</label><input id="phone" dir="ltr" class="inp text-right" value="${esc(r.donor_phone || '')}"></div></div>
      <div><label class="lbl">كيف يظهر اسمه للعموم؟</label><select id="mode" class="inp"><option value="anon">فاعل خير (مجهول)</option><option value="real">باسمه الحقيقي</option><option value="alias">اسم مستعار</option></select><input id="alias" class="inp mt-2 hidden" placeholder="الاسم المستعار"></div>
      <div class="grid grid-cols-2 gap-3"><div><label class="lbl">المصدر / طريقة التبرع</label><select id="method" class="inp">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}" ${k === r.method ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label class="lbl">التاريخ</label><input id="when" type="date" class="inp" value="${toDateInput(r.donated_at)}"></div></div>
      <div><label class="lbl">التفاصيل</label><textarea id="details" rows="3" class="inp" placeholder="تفاصيل إضافية">${esc(r.details || '')}</textarea></div>
      <div><label class="lbl">الحالة</label><select id="status" class="inp"><option value="confirmed">مؤكد</option><option value="pending">في الانتظار</option><option value="rejected">مرفوض</option></select></div>
      <div><label class="lbl">مرفق (صورة أو PDF لإثبات التحويل)</label><input id="file" type="file" accept="image/*,application/pdf" class="text-xs w-full">${r.receipt_url ? `<p class="text-xs mt-1">المرفق الحالي: ${attachLink(r.receipt_url)} <span class="text-slate-400">(اختيار ملف جديد يستبدله)</span></p>` : ''}</div>
      <button id="save" class="btn btn-add w-full">حفظ</button></div>`, 'max-w-lg');
    const $$ = (s) => m.querySelector(s);
    $$('#mode').value = mode; $$('#status').value = r.status; $$('#alias').value = mode === 'alias' ? r.display_name : '';
    const sync = () => { const inKind = m.querySelector('[name=kind]:checked').value === 'in_kind'; $$('#rowAmount').classList.toggle('hidden', inKind); $$('#rowItem').classList.toggle('hidden', !inKind); $$('#alias').classList.toggle('hidden', $$('#mode').value !== 'alias'); };
    m.addEventListener('change', sync); sync();
    $$('#save').onclick = async () => {
      const kind = m.querySelector('[name=kind]:checked').value, amount = Number($$('#amount').value), item = $$('#item').value.trim(), dname = $$('#dname').value.trim(), md = $$('#mode').value;
      if (kind === 'money' && !(amount > 0)) return toast('أدخل مبلغاً صحيحاً', 'err');
      if (kind === 'in_kind' && !item) return toast('صف التبرع العيني', 'err');
      if (md === 'real' && !dname) return toast('أدخل اسم المتبرع أولاً', 'err');
      if (md === 'alias' && !$$('#alias').value.trim()) return toast('أدخل الاسم المستعار', 'err');
      const btn = $$('#save'); busy(btn, true, 'جارٍ الحفظ...');
      try {
        const payload = { kind, amount: kind === 'money' ? amount : null, item: kind === 'in_kind' ? item : null, donor_name: dname || null, donor_phone: $$('#phone').value.trim() || null,
          display_name: md === 'anon' ? null : md === 'real' ? dname : $$('#alias').value.trim(), method: $$('#method').value, donated_at: fromDateInput($$('#when').value), details: $$('#details').value.trim() || null, status: $$('#status').value };
        const file = $$('#file').files[0]; if (file) payload.receipt_url = await upload(file, 'receipts');
        Object.assign(payload, { statement_url: null, statement_img_url: null });
        const { data: saved, error } = await (id ? sb.from('donations').update(payload).eq('id', id) : sb.from('donations').insert(payload)).select('id').single();
        if (error) throw error; close(); toast('تم الحفظ'); await show(); ctx.refreshBadges();
        if (payload.status === 'confirmed') { await regenDonationStatement(saved.id); await show(); }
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
    if (e.target.closest('[data-stmt]')) return showDonationStatement(row, show);
    const s = e.target.closest('[data-s]');
    if (s) {
      const r = await sb.from('donations').update({ status: s.dataset.s, statement_url: null, statement_img_url: null }).eq('id', id);
      if (r.error) return toast(r.error.message, 'err'); toast('تم'); await show(); ctx.refreshBadges();
      if (s.dataset.s === 'confirmed') { await regenDonationStatement(id); await show(); }
      return;
    }
    if (e.target.closest('[data-del]')) {
      if (!confirm('حذف هذا التبرع؟')) return;
      const r = await sb.from('donations').delete().eq('id', id);
      if (r.error) return toast(r.error.message, 'err'); toast('تم'); await show(); ctx.refreshBadges();
      return;
    }
    if (e.target.closest('[data-row]') && !e.target.closest('[data-no-row]')) openDetails(row);
  };
  return { show };
}
