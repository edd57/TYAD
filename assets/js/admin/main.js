import { sb } from '../supabase.js';
import { $, toast, loadSettings, applyBrand, copyText } from '../ui.js';
import { ROLES, can } from './permissions.js';

const { data: { session } } = await sb.auth.getSession();
if (!session) { location.replace('/login'); await new Promise(() => {}); }

const { data: me } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
if (!me || !me.active) { await sb.auth.signOut(); location.replace('/login?reason=denied'); await new Promise(() => {}); }
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.replace('/login'); });

applyBrand(await loadSettings());
$('who').textContent = `${me.full_name || me.email} • ${ROLES[me.role]?.label || me.role}`;
$('logout').onclick = () => sb.auth.signOut();
$('copyLink').onclick = () => copyText(location.origin + '/register');

if (me.role === 'member') {
  $('who').textContent = me.full_name;
  $('copyLink').remove();
  await (await import('./portal.js')).mountPortal();
  await new Promise(() => {});
}

const TABS = [
  { id: 'dashboard', icon: 'fa-chart-pie', label: 'إحصائيات عامة', any: ['members.view', 'members.edit', 'requests.approve', 'payments.mark', 'donations.manage', 'expenses.manage', 'community.manage', 'audit.view', 'settings.edit'], load: () => import('./dashboard.js') },
  { id: 'members', icon: 'fa-users', label: 'المنخرطون', any: ['members.view', 'members.edit', 'requests.approve', 'payments.mark'], badge: 'requests', load: () => import('./members.js') },
  { id: 'donations', icon: 'fa-hand-holding-heart', label: 'التبرعات', any: ['donations.manage'], badge: 'donations', load: () => import('./donations.js') },
  { id: 'expenses', icon: 'fa-money-bill-transfer', label: 'المصاريف', any: ['expenses.manage'], load: () => import('./expenses.js') },
  { id: 'programs', icon: 'fa-book-open', label: 'البرامج', any: ['operations.manage'], load: () => import('./programs.js') },
  { id: 'community', icon: 'fa-bullhorn', label: 'الأنشطة والأفكار', any: ['community.manage'], badge: 'ideas', load: () => import('./community.js') },
  { id: 'letters', icon: 'fa-file-signature', label: 'الوثائق الرسمية', any: ['members.edit', 'community.manage', 'settings.edit'], load: () => import('./letters.js') },
  { id: 'archive', icon: 'fa-box-archive', label: 'الأرشيف', any: ['members.view', 'members.edit', 'donations.manage', 'expenses.manage', 'community.manage', 'operations.manage', 'settings.edit'], load: () => import('./archive.js') },
  { id: 'whatsapp', brand: true, icon: 'fa-whatsapp', label: 'التواصل', any: ['members.edit', 'community.manage'], load: () => import('./whatsapp.js') },
  { id: 'team', icon: 'fa-user-shield', label: 'الحسابات والصلاحيات', president: true, load: () => import('./team.js') },
  { id: 'settings', icon: 'fa-gear', label: 'الإعدادات', any: ['settings.edit'], load: () => import('./settings.js') },
  { id: 'audit', icon: 'fa-clock-rotate-left', label: 'سجل العمليات', any: ['audit.view'], load: () => import('./audit.js') },
];

const visible = TABS.filter((t) => (t.president ? me.role === 'president' : t.any.some((p) => can(me, p))));
if (!visible.length) { $('panels').innerHTML = '<p class="text-center text-slate-500 py-20 font-bold">لا تملك أي صلاحية بعد. اطلب من الرئيس تفعيل صلاحياتك.</p>'; }

$('tabs').innerHTML = visible.map((t) => `<button data-t="${t.id}" class="tabBtn flex items-center gap-2"> ${t.label} <i class="${t.brand ? 'fa-brands' : 'fa-solid'} ${t.icon}"></i><span data-badge="${t.badge || ''}" class="hidden bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full"></span></button>`).join('');
$('panels').innerHTML = visible.map((t) => `<section id="panel-${t.id}" class="hidden"></section>`).join('');

const ctx = { me, can: (p) => can(me, p), refreshBadges };
const mounted = {};
async function show(id) {
  document.querySelectorAll('.tabBtn').forEach((b) => b.classList.toggle('on', b.dataset.t === id));
  visible.forEach((t) => $('panel-' + t.id).classList.toggle('hidden', t.id !== id));
  const tab = visible.find((t) => t.id === id);
  try {
    if (!mounted[id]) { const mod = await tab.load(); mounted[id] = mod.mount($('panel-' + id), ctx); }
    await mounted[id].show();
  } catch (e) { console.error(e); toast(e.message || 'حدث خطأ', 'err'); }
  history.replaceState(null, '', '#' + id);
}
$('tabs').onclick = (e) => { const b = e.target.closest('.tabBtn'); if (b) show(b.dataset.t); };

async function refreshBadges() {
  const count = async (tb, f) => { let q = sb.from(tb).select('id', { count: 'exact', head: true }); q = f(q); const { count: c } = await q; return c || 0; };
  const jobs = {
    requests: (can(me, 'requests.approve') || can(me, 'payments.mark')) && (() => count('members', (q) => q.eq('status', 'pending'))),
    donations: can(me, 'donations.manage') && (() => count('donations', (q) => q.eq('status', 'pending'))),
    ideas: can(me, 'community.manage') && (() => count('ideas', (q) => q.eq('is_read', false))),
  };
  for (const [k, fn] of Object.entries(jobs)) {
    const el = document.querySelector(`[data-badge="${k}"]`); if (!el || !fn) continue;
    const n = await fn(); el.textContent = n; el.classList.toggle('hidden', !n);
  }
}

import('./push.js').then((m) => m.mountPush($('pushBtn'), refreshBadges)).catch(console.error);

if (visible.length) {
  refreshBadges();
  const start = visible.find((t) => '#' + t.id === location.hash) || visible[0];
  show(start.id);
}
