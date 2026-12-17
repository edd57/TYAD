// President only: create accounts, set role + granular permissions, reset passwords, deactivate, delete.
import { sb } from '../supabase.js';
import { esc, toast, busy } from '../ui.js';
import { ROLES, PERMS, permCheckboxes } from './permissions.js';
import { modal } from './modal.js';

async function manage(body) {
  const { data, error } = await sb.functions.invoke('manage-users', { body });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} throw new Error(msg); }
  if (data?.error) throw new Error(data.error);
  return data;
}
const roleOptions = (sel) => Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v.label}</option>`).join('');
const checked = (root) => [...root.querySelectorAll('input[name=perm]:checked')].map((c) => c.value);
const applyDefaults = (root, role) => root.querySelectorAll('input[name=perm]').forEach((c) => (c.checked = ROLES[role].perms.includes(c.value)));
const isFullAdmin = (role) => role === 'president' || role === 'site_admin';

export function mount(el, ctx) {
  el.innerHTML = `<div class="space-y-5">
    <div class="card space-y-4"><h2 class="font-black text-tyadDark"><i class="fa-solid fa-user-plus"></i> إنشاء حساب جديد</h2>
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3"><div><label class="lbl">الاسم</label><input id="n" class="inp"></div><div><label class="lbl">البريد الإلكتروني</label><input id="e" type="email" dir="ltr" class="inp text-right"></div>
        <div><label class="lbl">كلمة المرور (8+ أحرف)</label><input id="p" dir="ltr" class="inp text-right"></div><div><label class="lbl">الدور</label><select id="r" class="inp">${roleOptions('secretary')}</select></div></div>
      <div><p class="lbl">الصلاحيات (تُملأ تلقائياً حسب الدور ويمكنك تعديلها)</p><div id="perms" class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 bg-slate-50 p-3 rounded-xl border">${permCheckboxes(ROLES.secretary.perms)}</div></div>
      <button id="create" class="btn bg-tyadBlue hover:bg-tyadDark text-white"><i class="fa-solid fa-plus"></i> إنشاء الحساب</button></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">الاسم</th><th class="p-3">البريد</th><th class="p-3">الدور</th><th class="p-3">الصلاحيات</th><th class="p-3">الحالة</th><th></th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  let rows = [];

  q('#r').onchange = () => applyDefaults(q('#perms'), q('#r').value);
  q('#create').onclick = async () => {
    const btn = q('#create'); busy(btn, true);
    try {
      await manage({ action: 'create', full_name: q('#n').value.trim(), email: q('#e').value.trim(), password: q('#p').value, role: q('#r').value, permissions: checked(q('#perms')) });
      toast('تم إنشاء الحساب'); ['#n', '#e', '#p'].forEach((s) => (q(s).value = '')); await show();
    } catch (e) { toast(e.message, 'err'); } finally { busy(btn, false); }
  };

  async function show() {
    const { data, error } = await sb.from('profiles').select('*').neq('role', 'member').order('email');
    if (error) return toast(error.message, 'err');
    rows = data;
    q('#body').innerHTML = rows.map((p) => `<tr data-id="${p.id}"><td class="p-3 font-bold">${esc(p.full_name || '—')}</td><td class="p-3" dir="ltr">${esc(p.email)}</td>
      <td class="p-3"><span class="bg-blue-50 text-tyadBlue text-xs font-extrabold px-2.5 py-1 rounded-lg">${ROLES[p.role]?.label || p.role}</span></td>
      <td class="p-3 text-xs text-slate-500 max-w-xs">${isFullAdmin(p.role) ? 'كل الصلاحيات' : (p.permissions || []).map((k) => PERMS[k]).filter(Boolean).join(' • ') || 'لا شيء'}</td>
      <td class="p-3">${p.active ? '<span class="text-tyadGreen text-xs font-bold">مفعّل</span>' : '<span class="text-red-600 text-xs font-bold">معطّل</span>'}</td>
      <td class="p-3"><button data-edit class="btn bg-slate-100 text-xs !py-1.5"><i class="fa-solid fa-pen"></i> تعديل</button></td></tr>`).join('');
  }

  q('#body').onclick = (e) => {
    const id = e.target.closest('tr')?.dataset.id; if (!id || !e.target.closest('[data-edit]')) return;
    const p = rows.find((x) => x.id === id), self = p.id === ctx.me.id;
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-1">${esc(p.full_name || p.email)}</h3><p class="text-xs text-slate-400 mb-4" dir="ltr">${esc(p.email)}</p>
      <div class="space-y-3"><div><label class="lbl">الاسم</label><input id="n" class="inp" value="${esc(p.full_name || '')}"></div>
      <div><label class="lbl">الدور</label><select id="r" class="inp" ${self ? 'disabled' : ''}>${roleOptions(p.role)}</select></div>
      <div id="perms" class="grid grid-cols-1 gap-2 bg-slate-50 p-3 rounded-xl border">${permCheckboxes(p.permissions || [])}</div>
      <label class="flex items-center gap-2 text-sm font-bold"><input id="act" type="checkbox" ${p.active ? 'checked' : ''} ${self ? 'disabled' : ''}> الحساب مفعّل</label>
      <button id="save" class="btn w-full bg-tyadBlue text-white">حفظ التعديلات</button>
      <div class="border-t pt-3 space-y-2"><label class="lbl">إعادة تعيين كلمة المرور</label><div class="flex gap-2"><input id="pw" dir="ltr" class="inp text-right" placeholder="كلمة مرور جديدة (8+)"><button id="reset" class="btn bg-amber-500 text-white text-xs shrink-0">تعيين</button></div>
      ${self ? '' : '<button id="del" class="btn w-full bg-red-50 text-red-600"><i class="fa-solid fa-trash"></i> حذف الحساب نهائياً</button>'}</div></div>`);
    if (isFullAdmin(p.role)) m.querySelector('#perms').classList.add('opacity-50');
    m.querySelector('#r').onchange = () => applyDefaults(m.querySelector('#perms'), m.querySelector('#r').value);
    m.querySelector('#save').onclick = async () => {
      const patch = { full_name: m.querySelector('#n').value.trim(), permissions: checked(m.querySelector('#perms')) };
      if (!self) { patch.role = m.querySelector('#r').value; patch.active = m.querySelector('#act').checked; }
      const { error } = await sb.from('profiles').update(patch).eq('id', id);
      if (error) return toast(error.message, 'err'); close(); toast('تم الحفظ'); show();
    };
    m.querySelector('#reset').onclick = async () => { try { await manage({ action: 'password', user_id: id, password: m.querySelector('#pw').value, label: p.email }); toast('تم تغيير كلمة المرور'); m.querySelector('#pw').value = ''; } catch (err) { toast(err.message, 'err'); } };
    m.querySelector('#del')?.addEventListener('click', async () => {
      if (!confirm('حذف هذا الحساب نهائياً؟')) return;
      try { await manage({ action: 'delete', user_id: id, label: p.email }); close(); toast('تم الحذف'); show(); } catch (err) { toast(err.message, 'err'); }
    });
  };
  return { show };
}
