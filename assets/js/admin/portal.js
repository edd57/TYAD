// Read-only page for member accounts. All data comes from the member_portal() database function.
import { sb } from '../supabase.js';
import { $, esc, toast, fmtDate } from '../ui.js';

const T = { members: 'المنخرطون', activities: 'الأنشطة', donations: 'التبرعات', expenses: 'المصاريف', history: 'سجل العمليات' };
const A = { INSERT: 'إضافة', UPDATE: 'تعديل', DELETE: 'حذف' };
const link = (u) => (/^https:/.test(u || '') ? `<a class="text-tyadBlue underline" target="_blank" rel="noopener" href="${esc(u)}">التقرير</a>` : '');
const row = (title, sub, end = '') => `<div class="flex justify-between gap-3 py-2.5"><div><p class="font-bold">${esc(title)}</p><p class="text-xs text-slate-500">${esc(sub)}</p></div><div class="text-left text-sm">${end}</div></div>`;
const R = {
  members: (m) => `<div class="flex items-center gap-3 py-2">${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-10 h-10 rounded-full object-cover" alt="">` : '<i class="fa-solid fa-user w-10 text-center text-slate-300"></i>'}<div><p class="font-bold">${esc(m.full_name)}</p><p class="text-xs text-slate-500">${m.member_no ? '#' + m.member_no + ' • ' : ''}${esc(m.role)}</p></div></div>`,
  activities: (a) => row(a.title, [a.date && fmtDate(a.date), a.location, a.description].filter(Boolean).join(' • '), link(a.report)),
  donations: (d) => row(d.name, fmtDate(d.date), esc(d.amount ? d.amount + ' د.م' : d.item)),
  expenses: (x) => row(x.purpose, fmtDate(x.date), `<b>${esc(x.amount)} د.م</b> ${link(x.report)}`),
  history: (h) => row(`${A[h.action] || h.action} — ${T[h.entity] || h.entity}`, [h.user_name, h.summary].filter(Boolean).join(' • '), fmtDate(h.date)),
};

export async function mountPortal() {
  const { data, error } = await sb.rpc('member_portal');
  if (error) return toast(error.message, 'err');
  const keys = Object.keys(T).filter((k) => data[k]);
  $('tabs').innerHTML = keys.map((k) => `<button data-t="${k}" class="tabBtn">${T[k]}</button>`).join('');
  const show = (k) => {
    $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === k));
    $('panels').innerHTML = `<div class="card divide-y">${data[k]?.map(R[k]).join('') || '<p class="text-slate-400">لا توجد بيانات</p>'}</div><button id="chpw" class="btn bg-slate-100 text-xs mt-4"><i class="fa-solid fa-key"></i> تغيير كلمة المرور</button>`;
    $('chpw').onclick = async () => {
      const password = prompt('كلمة المرور الجديدة (8 أحرف على الأقل)');
      if (!password) return;
      if (password.length < 8) return toast('8 أحرف على الأقل', 'err');
      const { error: e } = await sb.auth.updateUser({ password });
      toast(e ? e.message : 'تم التغيير', e ? 'err' : undefined);
    };
  };
  $('tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) show(b.dataset.t); };
  show(keys[0]);
}
