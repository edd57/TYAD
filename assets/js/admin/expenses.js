import { sb } from '../supabase.js';
import { esc, toast, fmtDate, upload, busy, attachLink, toDateInput, fromDateInput, fmtStamp } from '../ui.js';
import { exportXlsx, exportPdf } from './export.js';
import { modal } from './modal.js';
import { showExpenseReport, regenExpenseReport } from './statements.js';
import { mountYearBar, getYears, inYears, registerYears, yearsLabel, yearsFile, yearsShort } from './years.js';

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
    <div class="grid grid-cols-2 lg:grid-cols-3 gap-3" id="stats"></div>
    <div class="card flex flex-wrap items-center justify-between gap-2"><div id="yearBar" class="w-full pb-3 border-b border-slate-100"></div><input id="s" class="inp !w-56" placeholder="بحث في سبب الصرف / المنفذ / التفاصيل">
      <div class="flex flex-wrap gap-2"><button id="xlsx" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button><button id="pdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button><button id="add" class="btn btn-add"><i class="fa-solid fa-plus"></i> تسجيل مصروف</button></div></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">التاريخ</th><th class="p-3">المبلغ</th><th class="p-3">صُرف في</th><th class="p-3">المنفذ</th><th class="p-3">الإثبات</th><th></th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  let rows = [];
  const yearBar = mountYearBar(q('#yearBar'), () => render());
  const inFrame = () => rows.filter((r) => inYears(r.spent_at));
  const filtered = () => { const t = q('#s').value.trim().toLowerCase(); return inFrame().filter((r) => !t || [r.purpose, r.spent_by, r.details].join(' ').toLowerCase().includes(t)); };

  function render() {
    const now = new Date(), frame = inFrame(), month = frame.filter((r) => { const d = new Date(r.spent_at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    const sum = (a) => a.reduce((s, r) => s + Number(r.amount), 0);
    q('#stats').innerHTML = [['مجموع المصاريف', sum(frame) + ' د.م', 'text-tyadOrange'], ['مصاريف هذا الشهر', sum(month) + ' د.م', 'text-tyadBlue'], ['عدد العمليات', frame.length, 'text-tyadDark']]
      .map((k) => `<div class="card !p-4"><p class="text-xs text-slate-500 font-bold">${k[0]}</p><p class="text-2xl font-black ${k[2]} mt-1">${k[1]}</p></div>`).join('');
    q('#body').innerHTML = filtered().map((r) => `<tr data-id="${r.id}"><td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.spent_at)}</td><td class="p-3 font-black text-tyadOrange whitespace-nowrap">${Number(r.amount)} د.م</td>
      <td class="p-3 font-bold text-tyadDark">${esc(r.purpose)}</td><td class="p-3 text-xs font-bold text-slate-700 whitespace-nowrap">${esc(r.spent_by || '—')}</td><td class="p-3">${attachLink(r.receipt_url)}</td>
      <td class="p-3 whitespace-nowrap"><button data-report class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600" title="تقرير المصروف (PDF)"><i class="fa-solid fa-file-pdf"></i></button> <button data-edit class="px-2 py-1.5 rounded-lg bg-slate-100"><i class="fa-solid fa-pen"></i></button> <button data-del class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('')
      || '<tr><td colspan="7" class="p-10 text-center text-slate-400 font-bold">لا توجد مصاريف خلال هذه الفترة</td></tr>';
  }
  async function show() { const { data, error } = await sb.from('expenses').select('*').order('spent_at', { ascending: false }); if (error) return toast(error.message, 'err'); rows = data; registerYears(rows.map((r) => r.spent_at)); yearBar.refresh(); render(); }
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
  q('#add').onclick = () => editor();
  q('#body').onclick = async (e) => {
    const id = e.target.closest('tr')?.dataset.id; if (!id) return;
    if (e.target.closest('[data-edit]')) return editor(id);
    if (e.target.closest('[data-report]')) return showExpenseReport(rows.find((x) => x.id === id), show);
    if (e.target.closest('[data-del]') && confirm('حذف هذا المصروف؟')) { const { error } = await sb.from('expenses').delete().eq('id', id); error ? toast(error.message, 'err') : show(); }
  };
  const spec = () => { const L = filtered(), total = L.reduce((s, r) => s + Number(r.amount), 0);
    return { category: 'expenses', archiveTitle: 'سجل المصاريف — ' + yearsShort(), title: 'سجل المصاريف — ' + yearsLabel(), sheet: 'المصاريف', filename: 'expenses-' + yearsFile(), rows: L, footer: `مجموع المصاريف (${yearsLabel()}): ${total} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.spent_at) }, { h: 'المبلغ (د.م)', v: (r) => Number(r.amount) }, { h: 'صُرف في', v: (r) => r.purpose }, { h: 'المنفذ', v: (r) => r.spent_by || '' }, { h: 'التفاصيل', v: (r) => r.details || '' },
      { h: 'رابط الإثبات', v: (r) => (r.receipt_url || '').split('?')[0], pdf: false }] }; };
  const run = (btn, fn) => async () => { busy(btn, true, 'جارٍ التحضير...'); try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); } finally { busy(btn, false); } };
  q('#xlsx').onclick = run(q('#xlsx'), exportXlsx); q('#pdf').onclick = run(q('#pdf'), exportPdf);
  return { show };
}
