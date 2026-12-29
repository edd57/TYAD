// President only: create accounts, set role + granular permissions, reset passwords, deactivate, delete.
import { sb } from '../supabase.js';
import { esc, toast, busy } from '../ui.js';
import { ROLES, PERMS, permCheckboxes } from './permissions.js';
import { modal } from './modal.js';
import { icon, badge, actBtn, pageHeader, renderDataList, loadingState, errorState } from './ds.js';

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
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    <div class="card !p-4 sm:!p-5 space-y-4">
      <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('user-plus', 'w-4 h-4 text-tyadBlue')}<span>إنشاء حساب جديد</span></h3>
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div><label class="lbl">الاسم</label><input id="n" class="inp"></div>
        <div><label class="lbl">البريد الإلكتروني</label><input id="e" type="email" dir="ltr" class="inp text-right"></div>
        <div><label class="lbl">كلمة المرور (8+ أحرف)</label><input id="p" dir="ltr" class="inp text-right"></div>
        <div><label class="lbl">الدور</label><select id="r" class="inp">${roleOptions('secretary')}</select></div>
      </div>
      <div>
        <p class="lbl">الصلاحيات (تُملأ تلقائياً حسب الدور ويمكنك تعديلها)</p>
        <div id="perms" class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">${permCheckboxes(ROLES.secretary.perms)}</div>
      </div>
      <button id="create" class="btn btn-add">${icon('plus', 'w-4 h-4')}<span>إنشاء الحساب</span></button>
    </div>
    <div id="listHost">${loadingState('جارٍ تحميل الحسابات...')}</div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let rows = [], loaded = false, sort = { key: 'email', dir: 'asc' };

  const COLUMNS = [
    { key: 'full_name', label: 'الاسم', sortKey: 'full_name', hideOnCard: true, render: (p) => `<b class="text-tyadDark">${esc(p.full_name || '—')}</b>` },
    { key: 'email', label: 'البريد', sortKey: 'email', nowrap: true, hideOnCard: true, render: (p) => `<span class="font-mono text-xs text-slate-600" dir="ltr">${esc(p.email)}</span>` },
    { key: 'role', label: 'الدور', sortKey: 'role', nowrap: true, render: (p) => badge(ROLES[p.role]?.label || p.role, 'blue') },
    { key: 'perms', label: 'الصلاحيات', cardFull: true, render: (p) => `<span class="text-xs text-slate-500">${isFullAdmin(p.role) ? 'كل الصلاحيات' : (p.permissions || []).map((k) => PERMS[k]).filter(Boolean).join(' • ') || 'لا شيء'}</span>` },
    { key: 'active', label: 'الحالة', sortKey: 'active', nowrap: true, hideOnCard: true, render: (p) => p.active ? badge('مفعّل', 'green') : badge('معطّل', 'red') },
  ];

  const renderActions = () => actBtn('edit', { attrs: 'data-edit', iconOnly: false });

  function render() {
    q('#headHost').innerHTML = pageHeader({
      iconName: 'shield-check',
      title: 'الحسابات والصلاحيات',
      subtitle: 'إدارة حسابات أعضاء المكتب والأدوار والصلاحيات',
      countHtml: badge(`${rows.length} حساب`, 'blue'),
    });

    const dir = sort.dir === 'asc' ? 1 : -1;
    const sorted = [...rows].sort((a, b) => {
      const va = String(a[sort.key] ?? ''), vb = String(b[sort.key] ?? '');
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
    });

    renderDataList(q('#listHost'), {
      items: sorted,
      columns: COLUMNS,
      sort,
      clickable: true,
      renderActions,
      cardHeader: (p) => ({
        title: esc(p.full_name || '—'),
        subtitle: `<span class="font-mono" dir="ltr">${esc(p.email)}</span>`,
        badge: p.active ? badge('مفعّل', 'green') : badge('معطّل', 'red'),
      }),
      empty: { iconName: 'shield-check', title: 'لا توجد حسابات' },
    });
  }

  q('#r').onchange = () => applyDefaults(q('#perms'), q('#r').value);
  q('#create').onclick = async () => {
    const btn = q('#create'); busy(btn, true);
    try {
      await manage({ action: 'create', full_name: q('#n').value.trim(), email: q('#e').value.trim(), password: q('#p').value, role: q('#r').value, permissions: checked(q('#perms')) });
      toast('تم إنشاء الحساب'); ['#n', '#e', '#p'].forEach((s) => (q(s).value = '')); await show();
    } catch (e) { toast(e.message, 'err'); } finally { busy(btn, false); }
  };

  async function show() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل الحسابات...');
    const { data, error } = await sb.from('profiles').select('*').neq('role', 'member').order('email');
    if (error) { q('#listHost').innerHTML = errorState(error.message, 'data-retry'); return toast(error.message, 'err'); }
    rows = data; loaded = true;
    render();
  }

  function openEditor(p) {
    const self = p.id === ctx.me.id;
    const { el: m, close } = modal(`<h3 class="font-black text-tyadDark mb-1">${esc(p.full_name || p.email)}</h3><p class="text-xs text-slate-400 mb-4 font-mono" dir="ltr">${esc(p.email)}</p>
      <div class="space-y-3"><div><label class="lbl">الاسم</label><input id="n" class="inp" value="${esc(p.full_name || '')}"></div>
      <div><label class="lbl">الدور</label><select id="r" class="inp" ${self ? 'disabled' : ''}>${roleOptions(p.role)}</select></div>
      <div id="perms" class="grid grid-cols-1 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">${permCheckboxes(p.permissions || [])}</div>
      <label class="flex items-center gap-2 text-sm font-bold"><input id="act" type="checkbox" ${p.active ? 'checked' : ''} ${self ? 'disabled' : ''}> الحساب مفعّل</label>
      <button id="save" class="btn btn-add w-full">حفظ التعديلات</button>
      <div class="border-t pt-3 space-y-2"><label class="lbl">إعادة تعيين كلمة المرور</label><div class="flex gap-2"><input id="pw" dir="ltr" class="inp text-right" placeholder="كلمة مرور جديدة (8+)"><button id="reset" class="btn bg-amber-500 hover:bg-amber-600 text-white text-xs shrink-0">تعيين</button></div>
      ${self ? '' : `<button id="del" class="btn w-full bg-red-50 hover:bg-red-100 text-red-600">${icon('trash-2', 'w-4 h-4')}<span>حذف الحساب نهائياً</span></button>`}</div></div>`);
    if (isFullAdmin(p.role)) m.querySelector('#perms').classList.add('opacity-50');
    m.querySelector('#r').onchange = () => applyDefaults(m.querySelector('#perms'), m.querySelector('#r').value);
    m.querySelector('#save').onclick = async () => {
      const patch = { full_name: m.querySelector('#n').value.trim(), permissions: checked(m.querySelector('#perms')) };
      if (!self) { patch.role = m.querySelector('#r').value; patch.active = m.querySelector('#act').checked; }
      const { error } = await sb.from('profiles').update(patch).eq('id', p.id);
      if (error) return toast(error.message, 'err'); close(); toast('تم الحفظ'); show();
    };
    m.querySelector('#reset').onclick = async () => { try { await manage({ action: 'password', user_id: p.id, password: m.querySelector('#pw').value, label: p.email }); toast('تم تغيير كلمة المرور'); m.querySelector('#pw').value = ''; } catch (err) { toast(err.message, 'err'); } };
    m.querySelector('#del')?.addEventListener('click', async () => {
      if (!confirm('حذف هذا الحساب نهائياً؟')) return;
      try { await manage({ action: 'delete', user_id: p.id, label: p.email }); close(); toast('تم الحذف'); show(); } catch (err) { toast(err.message, 'err'); }
    });
  }

  q('#listHost').onclick = (e) => {
    if (e.target.closest('[data-retry]')) return show();
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); return; }
    const holder = e.target.closest('[data-id]'); if (!holder) return;
    const p = rows.find((x) => x.id === holder.dataset.id); if (!p) return;
    if (e.target.closest('[data-edit]') || e.target.closest('[data-row]')) openEditor(p);
  };
  return { show };
}
