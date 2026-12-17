import { sb } from '../supabase.js';
import { esc, toast } from '../ui.js';
import { modal } from './modal.js';

export async function accountModal(m) {
  const { el } = modal(`<h3 class="font-black text-tyadDark mb-3"><i class="fa-solid fa-key"></i> حساب ${esc(m.full_name)}</h3><div id="acc" class="space-y-2 text-sm">...</div>`);
  const box = el.querySelector('#acc');
  const call = async (action) => {
    const { data, error } = await sb.functions.invoke('manage-users', { body: { action, member_id: m.id } });
    if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} throw new Error(msg); }
    return data;
  };
  const btn = (a, label, cls) => `<button data-a="${a}" class="btn w-full ${cls}">${label}</button>`;
  async function draw(pass) {
    const { account: a } = await call('member_status');
    const phone = String(m.phone || '');
    const text = pass && `السلام عليكم ${m.full_name}،\nتم إنشاء حساب العضوية ديالك بنجاح.\nالرابط: ${location.origin}/login\nالدخول: ${pass.login}\nكلمة المرور: ${pass.password}`;
    box.innerHTML = !a
      ? `<p class="font-bold text-slate-500">لا يوجد حساب.</p>${/^0\d{9}$/.test(phone) ? btn('member_create', 'إنشاء الحساب', 'bg-tyadBlue text-white') : '<p class="text-red-600 text-xs">أضف رقم هاتف صحيحاً أولاً.</p>'}`
      : `<p class="font-bold">الحساب ${a.active ? 'مفعّل' : 'معطّل'} — الدخول: <span dir="ltr">${esc(a.login)}</span></p>
        ${pass ? `<p>كلمة المرور: <code dir="ltr" class="font-black">${esc(pass.password)}</code></p><a target="_blank" rel="noopener" class="btn w-full bg-tyadGreen text-white" href="https://wa.me/212${esc(pass.login.slice(1))}?text=${encodeURIComponent(text)}"><i class="fa-brands fa-whatsapp"></i> إرسال عبر واتساب</a>` : '<p class="text-xs text-slate-500">كلمة المرور لا تُحفظ. لإرسالها من جديد أعد تعيينها.</p>'}
        ${btn('member_reset', 'كلمة مرور جديدة', 'bg-amber-500 text-white')}${btn('member_toggle', a.active ? 'تعطيل' : 'تفعيل', 'bg-slate-100')}${btn('member_delete', 'حذف الحساب', 'bg-red-50 text-red-600')}`;
  }
  box.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if ((a === 'member_delete' || a === 'member_reset') && !confirm('متأكد؟')) return;
    b.disabled = true;
    try { const r = await call(a); await draw(r.password ? r : null); } catch (err) { toast(err.message, 'err'); b.disabled = false; }
  };
  try { await draw(); } catch (e) { box.textContent = e.message; }
}
