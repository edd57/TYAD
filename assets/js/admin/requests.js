import { sb } from '../supabase.js';
import { $, esc, toast, fmtDateTime } from '../ui.js';
import { store, loadMembers, pending } from './store.js';
import { modal } from './modal.js';
import { regenerate } from './documents.js';

export function mount(el, ctx) {
  el.innerHTML = `<div class="space-y-4"><div class="card"><h2 class="font-black text-tyadDark"><i class="fa-solid fa-inbox"></i> طلبات الانخراط الواردة</h2><p class="text-xs text-slate-500">كل استمارة يملؤها زائر من الموقع تظهر هنا في انتظار المراجعة.</p></div><div id="list" class="grid gap-3 md:grid-cols-2"></div></div>`;
  const list = el.querySelector('#list');
  const canPay = ctx.can('payments.mark') || ctx.can('requests.approve');
  function render() {
    list.innerHTML = pending().map((m) => `<div class="card space-y-3" data-id="${m.id}">
      <div class="flex gap-3"><div class="w-14 h-14 rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 text-slate-300 text-xl">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : '<i class="fa-solid fa-user"></i>'}</div>
        <div class="min-w-0"><p class="font-extrabold text-tyadDark">${esc(m.full_name)}</p><p class="text-xs text-slate-500" dir="ltr">${esc(m.cin)} • ${esc(m.phone)}</p>
        <p class="text-xs mt-0.5">${m.pay_method === 'bank' ? '<i class="fa-solid fa-building-columns text-tyadBlue"></i> تحويل بنكي' : '<i class="fa-solid fa-money-bill-wave text-tyadGreen"></i> نقداً'} ${m.receipt_url ? `<a href="#" data-zoom="${esc(m.receipt_url)}" class="text-tyadBlue underline mr-2">عرض الوصل</a>` : ''}</p>
        <p class="text-[10px] text-slate-400">${fmtDateTime(m.created_at)}</p></div></div>
      <div class="flex gap-2">${canPay ? '<button data-s="approved" data-paid="1" class="btn flex-1 bg-tyadGreen text-white text-xs">قبول + مؤدى</button>' : ''}
        <button data-s="approved" data-paid="0" class="btn flex-1 bg-tyadBlue text-white text-xs">قبول</button>
        <button data-s="rejected" data-paid="0" class="btn bg-red-50 text-red-600 text-xs">رفض</button></div></div>`).join('')
      || '<div class="md:col-span-2 py-14 text-center text-slate-400"><i class="fa-solid fa-inbox text-4xl mb-2"></i><p class="font-bold text-sm">لا توجد طلبات جديدة</p></div>';
  }
  list.onclick = async (e) => {
    const z = e.target.closest('[data-zoom]');
    if (z) { e.preventDefault(); return modal(`<img src="${esc(z.dataset.zoom)}" class="w-full rounded-xl" alt="">`, 'max-w-2xl'); }
    const b = e.target.closest('[data-s]'); if (!b) return;
    if (b.dataset.s === 'rejected' && !confirm('رفض هذا الطلب؟')) return;
    const id = b.closest('[data-id]').dataset.id, paid = b.dataset.paid === '1';
    const { error } = await sb.from('members').update({ status: b.dataset.s, paid }).eq('id', id);
    if (error) return toast(error.message, 'err');
    toast('تم'); await show(); ctx.refreshBadges();
    if (paid && b.dataset.s === 'approved') await regenerate(id);
  };
  async function show() { await loadMembers(); render(); }
  return { show };
}
