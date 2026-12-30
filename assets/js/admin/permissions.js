export const PERMS = {
  'members.view': 'عرض المنخرطين',
  'members.edit': 'إضافة وتعديل المنخرطين',
  'members.delete': 'حذف المنخرطين',
  'requests.approve': 'قبول / رفض طلبات الانخراط',
  'payments.mark': 'تسجيل أداء واجب الانخراط',
  'donations.manage': 'تدبير التبرعات',
  'expenses.manage': 'تدبير المصاريف',
  'community.manage': 'الأنشطة وصندوق الأفكار',
  'operations.manage': 'تدبير البرامج (الكتب والتلاميذ)',
  'audit.view': 'الاطلاع على سجل العمليات',
  'settings.edit': 'تعديل إعدادات الجمعية',
  'census.manage': 'إحصاء الدوار (معطيات سرية)',
};
// Default permission sets offered when creating an account (president can customise each one).
export const ROLES = {
  president: { label: 'الرئيس', perms: Object.keys(PERMS) },
  vice_president: { label: 'نائب الرئيس', perms: ['members.view', 'members.edit', 'requests.approve', 'community.manage', 'audit.view'] },
  treasurer: { label: 'أمين المال', perms: ['members.view', 'requests.approve', 'payments.mark', 'donations.manage', 'expenses.manage'] },
  vice_treasurer: { label: 'نائب أمين المال', perms: ['members.view', 'payments.mark', 'donations.manage', 'expenses.manage'] },
  secretary: { label: 'الكاتب العام', perms: ['members.view', 'members.edit', 'members.delete', 'requests.approve', 'community.manage'] },
  vice_secretary: { label: 'نائب الكاتب العام', perms: ['members.view', 'members.edit', 'requests.approve', 'community.manage'] },
  advisor: { label: 'المستشار', perms: ['members.view'] },
  viewer: { label: 'مشاهد', perms: ['members.view'] },
  site_admin: { label: 'Admin', perms: ['members.view', 'members.edit', 'members.delete', 'requests.approve', 'payments.mark', 'donations.manage', 'expenses.manage', 'community.manage', 'audit.view', 'settings.edit', 'census.manage'] },
};
export const POSITIONS = ['الرئيس', 'نائب الرئيس', 'أمين المال', 'نائب أمين المال', 'الكاتب العام', 'نائب الكاتب العام', 'المستشار'];
export const can = (me, p) => !!me && me.active && (me.role === 'president' || me.role === 'site_admin' || (me.permissions || []).includes(p));
export const permCheckboxes = (selected = [], name = 'perm') =>
  Object.entries(PERMS).map(([k, l]) => `<label class="flex items-center gap-2 text-xs font-bold text-slate-700"><input type="checkbox" name="${name}" value="${k}" ${selected.includes(k) ? 'checked' : ''}> ${l}</label>`).join('');
