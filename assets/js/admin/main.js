import { sb } from '../supabase.js';
import { $, toast, loadSettings, applyBrand, copyText } from '../ui.js';
import { ROLES, can } from './permissions.js';
import { mountNav } from './nav.js';

const { data: { session } } = await sb.auth.getSession();
if (!session) { location.replace('/login'); await new Promise(() => {}); }

const { data: me } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
if (!me || !me.active) { await sb.auth.signOut(); location.replace('/login?reason=denied'); await new Promise(() => {}); }
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.replace('/login'); });

applyBrand(await loadSettings());
$('who').textContent = `${me.full_name || me.email} • ${ROLES[me.role]?.label || me.role}`;
$('copyLink').onclick = () => copyText(location.origin + '/register');

if (me.role === 'member') {
  $('who').textContent = me.full_name;
  $('copyLink').remove();
  await (await import('./portal.js')).mountPortal();
  await new Promise(() => {});
}

const TABS = [
  { id: 'dashboard', icon: 'pie-chart', label: 'إحصائيات عامة', any: ['members.view', 'members.edit', 'requests.approve', 'payments.mark', 'donations.manage', 'expenses.manage', 'community.manage', 'audit.view', 'settings.edit'], load: () => import('./dashboard.js') },
  { id: 'members', icon: 'users', label: 'المنخرطون', any: ['members.view', 'members.edit', 'requests.approve', 'payments.mark'], badge: 'requests', load: () => import('./members.js') },
  { id: 'donations', icon: 'heart-handshake', label: 'التبرعات', any: ['donations.manage'], badge: 'donations', load: () => import('./donations.js') },
  { id: 'expenses', icon: 'arrow-left-right', label: 'المصاريف', any: ['expenses.manage'], load: () => import('./expenses.js') },
  { id: 'programs', icon: 'book-open', label: 'البرامج', any: ['operations.manage'], load: () => import('./programs.js') },
  { id: 'census', icon: 'home', label: 'إحصاء الدوار', any: ['census.manage'], load: () => import('./census.js') },
  { id: 'community', icon: 'megaphone', label: 'الأنشطة والأفكار', any: ['community.manage'], badge: 'ideas', load: () => import('./community.js') },
  { id: 'letters', icon: 'file-pen', label: 'الوثائق الرسمية', any: ['members.edit', 'community.manage', 'settings.edit'], load: () => import('./letters.js') },
  { id: 'archive', icon: 'archive', label: 'الأرشيف', any: ['members.view', 'members.edit', 'donations.manage', 'expenses.manage', 'community.manage', 'operations.manage', 'settings.edit'], load: () => import('./archive.js') },
  { id: 'whatsapp', brand: true, icon: 'fa-whatsapp', label: 'التواصل', any: ['members.edit', 'community.manage'], load: () => import('./whatsapp.js') },
  { id: 'team', icon: 'shield-check', label: 'الحسابات والصلاحيات', president: true, load: () => import('./team.js') },
  { id: 'settings', icon: 'settings', label: 'الإعدادات', any: ['settings.edit'], load: () => import('./settings.js') },
  { id: 'audit', icon: 'history', label: 'سجل العمليات', any: ['audit.view'], load: () => import('./audit.js') },
];

const visible = TABS.filter((t) => (t.president ? me.role === 'president' : t.any.some((p) => can(me, p))));
if (!visible.length) { $('panels').innerHTML = '<p class="text-center text-slate-500 py-20 font-bold">لا تملك أي صلاحية بعد. اطلب من الرئيس تفعيل صلاحياتك.</p>'; }

$('panels').innerHTML = visible.map((t) => `<section id="panel-${t.id}" class="hidden"></section>`).join('');

const ctx = { me, can: (p) => can(me, p), refreshBadges };
const mounted = {};
const nav = mountNav(visible, (id) => show(id));

async function show(id) {
  nav.setActive(id);
  visible.forEach((t) => $('panel-' + t.id).classList.toggle('hidden', t.id !== id));
  const tab = visible.find((t) => t.id === id);
  try {
    if (!mounted[id]) { const mod = await tab.load(); mounted[id] = mod.mount($('panel-' + id), ctx); }
    await mounted[id].show();
  } catch (e) { console.error(e); toast(e.message || 'حدث خطأ', 'err'); }
  history.replaceState(null, '', '#' + id);
}

async function refreshBadges() {
  const count = async (tb, f) => { let q = sb.from(tb).select('id', { count: 'exact', head: true }); q = f(q); const { count: c } = await q; return c || 0; };
  const jobs = {
    requests: (can(me, 'requests.approve') || can(me, 'payments.mark')) && (() => count('members', (q) => q.eq('status', 'pending'))),
    donations: can(me, 'donations.manage') && (() => count('donations', (q) => q.eq('status', 'pending'))),
    ideas: can(me, 'community.manage') && (() => count('ideas', (q) => q.eq('is_read', false))),
  };
  for (const [k, fn] of Object.entries(jobs)) {
    if (!fn) continue;
    nav.setBadge(k, await fn());
  }
}

import('./push.js').then((m) => m.mountPush($('pushBtn'), refreshBadges)).catch(console.error);

if (visible.length) {
  refreshBadges();
  const start = visible.find((t) => '#' + t.id === location.hash) || visible[0];
  show(start.id);
}
