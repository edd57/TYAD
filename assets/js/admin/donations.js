import { sb } from '../supabase.js';
import { esc, toast, fmtDate, waNum, upload, copyText, busy, attachLink, toDateInput, fromDateInput, fmtStamp } from '../ui.js';
import { exportXlsx, exportPdf } from './export.js';
import { modal } from './modal.js';
import { showDonationStatement, regenDonationStatement } from './statements.js';
import { mountYearBar, getYears, inYears, registerYears, yearsLabel, yearsFile, yearsShort } from './years.js';

const ST = { pending: ['في الانتظار', 'bg-orange-100 text-tyadOrange'], confirmed: ['مؤكد', 'bg-green-100 text-tyadGreen'], rejected: ['مرفوض', 'bg-red-100 text-red-600'] };
export const METHODS = { cash: 'نقداً', bank: 'تحويل بنكي', wire: 'حوالة (Wafacash / …)', cheque: 'شيك', other: 'أخرى' };
const donateUrl = () => location.origin + '/donate';

export function mount(el, ctx) {
  el.innerHTML = `<div class="space-y-4">
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3" id="stats"></div>
    <div class="card flex flex-wrap items-center justify-between gap-2">
      <div id="yearBar" class="w-full pb-3 border-b border-slate-100"></div>
      <div class="flex flex-wrap gap-2"><input id="s" class="inp !w-48" placeholder="بحث بالاسم / المادة"><select id="f" class="inp !w-auto"><option value="">كل الحالات</option><option value="pending">في الانتظار</option><option value="confirmed">مؤكدة</option><option value="rejected">مرفوضة</option></select></div>
      <div class="flex flex-wrap gap-2"><button id="xlsx" class="btn btn-xlsx"><i class="fa-solid fa-file-excel"></i> Excel</button><button id="pdf" class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button><button id="share" class="btn btn-secondary"><i class="fa-solid fa-share-nodes"></i> مشاركة رابط التبرعات</button>
        <button id="add" class="btn btn-add"><i class="fa-solid fa-plus"></i> تسجيل تبرع</button></div></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">التاريخ</th><th class="p-3">المتبرع</th><th class="p-3">التبرع</th><th class="p-3">المصدر</th><th class="p-3">المرفق</th><th class="p-3">الحالة</th><th></th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  let rows = [];
  const yearBar = mountYearBar(q('#yearBar'), () => render());
  const inFrame = () => rows.filter((r) => inYears(r.donated_at));

  const visible = () => { const f = q('#f').value, t = q('#s').value.trim().toLowerCase(); return inFrame().filter((r) => (!f || r.status === f) && (!t || [r.donor_name, r.display_name, r.item].join(' ').toLowerCase().includes(t))); };
  const spec = () => { const L = visible(), total = L.filter((r) => r.status === 'confirmed' && r.kind === 'money').reduce((s, r) => s + Number(r.amount), 0);
    return { category: 'donations', archiveTitle: 'سجل التبرعات — ' + yearsShort(), title: 'سجل التبرعات — ' + yearsLabel(), sheet: 'التبرعات', filename: 'donations-' + yearsFile(), rows: L, footer: `مجموع التبرعات المالية  (${yearsLabel()}): ${total} د.م`, columns: [
      { h: 'التاريخ', v: (r) => fmtStamp(r.donated_at) }, { h: 'المتبرع', v: (r) => r.donor_name || r.display_name || '—' },
      { h: 'النوع', v: (r) => (r.kind === 'in_kind' ? 'عيني' : 'مالي') }, { h: 'المبلغ (د.م)', v: (r) => (r.kind === 'money' ? Number(r.amount) : '') }, { h: 'التبرع العيني', v: (r) => r.item || '' },
      { h: 'المصدر', v: (r) => METHODS[r.method] || r.method || '' }, { h: 'الحالة', v: (r) => ST[r.status][0] }, { h: 'التفاصيل', v: (r) => r.details || '' },
      { h: 'اسم العرض للعموم', v: (r) => r.display_name || 'فاعل خير', pdf: false }, { h: 'الهاتف', v: (r) => r.donor_phone || '', pdf: false }, { h: 'المرفق', v: (r) => (r.receipt_url || '').split('?')[0], pdf: false }] }; };
  const run = (btn, fn) => async () => { busy(btn, true, 'جارٍ التحضير...'); try { await fn(spec()); } catch (e) { console.error(e); toast('تعذر التصدير: ' + e.message, 'err'); } finally { busy(btn, false); } };
  q('#xlsx').onclick = run(q('#xlsx'), exportXlsx); q('#pdf').onclick = run(q('#pdf'), exportPdf);
  function render() {
    const frame = inFrame(), conf = frame.filter((r) => r.status === 'confirmed'), money = conf.filter((r) => r.kind === 'money');
    q('#stats').innerHTML = [['مجموع التبرعات المالية ', money.reduce((s, r) => s + Number(r.amount), 0) + ' د.م', 'text-tyadGreen'], ['عدد التبرعات المؤكدة', conf.length, 'text-tyadBlue'],
      ['تبرعات عينية', conf.filter((r) => r.kind === 'in_kind').length, 'text-indigo-600'], ['في الانتظار', frame.filter((r) => r.status === 'pending').length, 'text-tyadOrange']]
      .map((k) => `<div class="card !p-4"><p class="text-xs text-slate-500 font-bold">${k[0]}</p><p class="text-2xl font-black ${k[2]} mt-1">${k[1]}</p></div>`).join('');
    q('#body').innerHTML = visible().map((r) => `<tr data-id="${r.id}">
      <td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.donated_at)}</td>
      <td class="p-3"><b class="text-tyadDark">${esc(r.donor_name || r.display_name || '—')}</b><p class="text-[11px] text-slate-400">يظهر للعموم: ${esc(r.display_name || 'فاعل خير')}</p>
        ${r.donor_phone ? `<a class="text-[11px] text-tyadGreen" dir="ltr" target="_blank" href="https://wa.me/${waNum(r.donor_phone)}">${esc(r.donor_phone)}</a>` : ''}</td>
      <td class="p-3">${r.kind === 'in_kind' ? `<span class="bg-indigo-50 text-indigo-600 text-[10px] font-extrabold px-2 py-0.5 rounded-md">عيني</span><p class="font-bold">${esc(r.item)}</p>` : `<b class="text-tyadGreen">${Number(r.amount)} د.م</b>`}</td>
      <td class="p-3 text-xs">${METHODS[r.method] || esc(r.method || '—')}</td><td class="p-3">${attachLink(r.receipt_url)}</td>
      <td class="p-3"><span class="text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${ST[r.status][1]}">${ST[r.status][0]}</span></td>
      <td class="p-3 whitespace-nowrap">${r.status === 'confirmed' ? '<button data-stmt class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600" title="بيان التبرع (PDF)"><i class="fa-solid fa-file-pdf"></i></button>' : ''}
        ${r.status !== 'confirmed' ? '<button data-s="confirmed" class="px-2 py-1.5 rounded-lg bg-green-50 text-tyadGreen" title="تأكيد"><i class="fa-solid fa-check"></i></button>' : ''}
        ${r.status === 'pending' ? '<button data-s="rejected" class="px-2 py-1.5 rounded-lg bg-orange-50 text-tyadOrange" title="رفض"><i class="fa-solid fa-ban"></i></button>' : ''}
        <button data-edit class="px-2 py-1.5 rounded-lg bg-slate-100" title="تعديل"><i class="fa-solid fa-pen"></i></button>
        <button data-del class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600" title="حذف"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('')
      || '<tr><td colspan="7" class="p-10 text-center text-slate-400 font-bold">لا توجد تبرعات خلال هذه الفترة</td></tr>';
  }
  async function show() { const { data, error } = await sb.from('donations').select('*').order('donated_at', { ascending: false }); if (error) return toast(error.message, 'err'); rows = data; registerYears(rows.map((r) => r.donated_at)); yearBar.refresh(); render(); }
  q('#f').onchange = render; q('#s').oninput = render;

  q('#share').onclick = () => {
    const text = 'ساهم في دعم أنشطة جمعية شباب تسيرة للتنمية عبر صندوق التبرعات:';
    const { el: m } = modal(`<h3 class="font-black text-tyadDark mb-3"><i class="fa-solid fa-share-nodes"></i> مشاركة رابط التبرعات</h3>
      <div class="flex items-center gap-2 bg-slate-100 rounded-xl p-2"><span dir="ltr" class="flex-1 text-xs font-mono break-all">${esc(donateUrl())}</span><button data-copy class="btn btn-add text-xs !py-1.5">نسخ</button></div>
      <div class="grid grid-cols-2 gap-2 mt-3"><a target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text + ' ' + donateUrl())}" class="btn bg-tyadGreen text-white"><i class="fa-brands fa-whatsapp"></i> واتساب</a>
        <button data-native class="btn btn-secondary"><i class="fa-solid fa-share-from-square"></i> مشاركة…</button></div>`, 'max-w-sm');
    m.querySelector('[data-copy]').onclick = () => copyText(donateUrl());
    m.querySelector('[data-native]').onclick = () => (navigator.share ? navigator.share({ title: 'صندوق التبرعات', text, url: donateUrl() }).catch(() => {}) : copyText(donateUrl()));
  };

  function editor(id) {
    const r = rows.find((x) => x.id === id) || { kind: 'money', method: 'cash', status: 'confirmed', donated_at: new Date().toISOString() };
    const mode = !r.display_name ? 'anon' : r.display_name === r.donor_name ? 'real' : 'alias';
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${id ? 'تعديل التبرع' : 'تسجيل تبرع'}</h3><div class="space-y-3">
      <div class="grid grid-cols-2 gap-2"><label class="cursor-pointer"><input type="radio" name="kind" value="money" class="peer sr-only" ${r.kind === 'money' ? 'checked' : ''}><div class="p-2.5 rounded-xl border-2 border-slate-200 peer-checked:border-tyadGreen peer-checked:bg-green-50 text-center text-sm font-bold"><i class="fa-solid fa-coins"></i> مبلغ مالي</div></label>
        <label class="cursor-pointer"><input type="radio" name="kind" value="in_kind" class="peer sr-only" ${r.kind === 'in_kind' ? 'checked' : ''}><div class="p-2.5 rounded-xl border-2 border-slate-200 peer-checked:border-indigo-500 peer-checked:bg-indigo-50 text-center text-sm font-bold"><i class="fa-solid fa-gift"></i> تبرع عيني</div></label></div>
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
  q('#add').onclick = () => editor();
  q('#body').onclick = async (e) => {
    const id = e.target.closest('tr')?.dataset.id; if (!id) return;
    if (e.target.closest('[data-edit]')) return editor(id);
    if (e.target.closest('[data-stmt]')) return showDonationStatement(rows.find((x) => x.id === id), show);
    const s = e.target.closest('[data-s]'); let r;
    if (s) r = await sb.from('donations').update({ status: s.dataset.s, statement_url: null, statement_img_url: null }).eq('id', id);
    else if (e.target.closest('[data-del]') && confirm('حذف هذا التبرع؟')) r = await sb.from('donations').delete().eq('id', id);
    else return;
    if (r.error) return toast(r.error.message, 'err'); toast('تم'); await show(); ctx.refreshBadges();
    if (s?.dataset.s === 'confirmed') { await regenDonationStatement(id); await show(); }
  };
  return { show };
}
