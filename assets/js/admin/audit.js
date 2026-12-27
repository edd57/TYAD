import { sb } from '../supabase.js';
import { esc, toast, fmtDateTime } from '../ui.js';

const ACT = { INSERT: ['إضافة', 'bg-green-100 text-tyadGreen'], UPDATE: ['تعديل', 'bg-blue-100 text-tyadBlue'], DELETE: ['حذف', 'bg-red-100 text-red-600'],
  CREATE_ACCOUNT: ['إنشاء حساب', 'bg-indigo-100 text-indigo-600'], MEMBER_CREATE: ['إنشاء حساب', 'bg-indigo-100 text-indigo-600'], RESET_PASSWORD: ['تغيير كلمة مرور', 'bg-amber-100 text-amber-700'], MEMBER_RESET: ['تغيير كلمة مرور', 'bg-amber-100 text-amber-700'], DELETE_ACCOUNT: ['حذف حساب', 'bg-red-100 text-red-600'] };
const ENT = { members: 'منخرط', donations: 'تبرع', ideas: 'فكرة', activities: 'نشاط', settings: 'الإعدادات', profiles: 'حساب', expenses: 'مصروف', books: 'كتاب', archive_docs: 'وثيقة مؤرشفة' };
const KEY = { status: 'الحالة', paid: 'الأداء', full_name: 'الاسم', cin: 'CIN', phone: 'الهاتف', title: 'الصفة', board_position: 'المنصب', fee: 'الواجب', role: 'الدور', permissions: 'الصلاحيات', active: 'التفعيل', amount: 'المبلغ', show_donations: 'إظهار التبرعات', donations_enabled: 'تفعيل التبرعات', rib_enabled: 'RIB', name: 'الاسم', kind: 'النوع', item: 'التبرع العيني', donor_name: 'المتبرع', method: 'المصدر', purpose: 'سبب الصرف', note: 'ملاحظة', details: 'التفاصيل', spent_by: 'المنفذ', paid_at: 'تاريخ الأداء', donated_at: 'تاريخ التبرع', spent_at: 'تاريخ الصرف' ,  };
const val = (v) => (v === null || v === undefined ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function details(a, ch) {
  if (!ch || !Object.keys(ch).length) return '';
  const rows = a === 'UPDATE'
    ? Object.entries(ch).filter(([k]) => !['photo_url', 'photos', 'receipt_url', 'logo', 'stamp', 'signature'].includes(k)).map(([k, [o, n]]) => `<li>${KEY[k] || k}: <span class="line-through text-slate-400">${esc(val(o))}</span> ← <b>${esc(val(n))}</b></li>`)
    : Object.entries(ch).map(([k, v]) => `<li>${KEY[k] || k}: <b>${esc(val(v))}</b></li>`);
  return rows.length ? `<details class="mt-1"><summary class="text-[11px] text-tyadBlue cursor-pointer">التفاصيل</summary><ul class="text-[11px] text-slate-600 mt-1 space-y-0.5 list-disc list-inside">${rows.join('')}</ul></details>` : '';
}

export function mount(el) {
  el.innerHTML = `<div class="space-y-4"><div class="card flex flex-wrap gap-3 items-center"><h2 class="font-black text-tyadDark ml-auto"><i class="fa-solid fa-clock-rotate-left"></i> سجل العمليات (من فعل ماذا ومتى)</h2>
    <select id="ent" class="inp !w-auto"><option value="">كل الأنواع</option>${Object.entries(ENT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input id="who" class="inp !w-48" placeholder="بحث باسم المستخدم">
    <button id="reload" class="btn bg-slate-100 text-xs"><i class="fa-solid fa-rotate"></i></button></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">الوقت</th><th class="p-3">المستخدم</th><th class="p-3">العملية</th><th class="p-3">العنصر</th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  let rows = [];
  const render = () => { const w = q('#who').value.trim().toLowerCase();
    q('#body').innerHTML = rows.filter((r) => (!w || (r.user_name || '').toLowerCase().includes(w))).map((r) => { const [l, c] = ACT[r.action] || [r.action, 'bg-slate-100'];
      return `<tr><td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDateTime(r.created_at)}</td><td class="p-3 font-bold text-tyadDark">${esc(r.user_name || '—')}</td>
      <td class="p-3"><span class="text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${c}">${l}</span></td><td class="p-3"><span class="text-xs text-slate-400">${ENT[r.entity] || r.entity}</span> <b>${esc(r.summary)}</b>${details(r.action, r.changes)}</td></tr>`; }).join('')
      || '<tr><td colspan="4" class="p-10 text-center text-slate-400 font-bold">لا توجد عمليات</td></tr>'; };
  async function show() { let query = sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300); if (q('#ent').value) query = query.eq('entity', q('#ent').value);
    const { data, error } = await query; if (error) return toast(error.message, 'err'); rows = data; render(); }
  q('#ent').onchange = show; q('#reload').onclick = show; q('#who').oninput = render;
  return { show };
}
