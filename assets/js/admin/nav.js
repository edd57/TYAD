// Shared navigation renderer for both Admin and Member panels:
// - Desktop (>= lg): sticky right sidebar (RTL inline-start) with a dedicated bottom actions section
// - Mobile (< lg): iOS Liquid Glass floating bottom tab bar + "المزيد" glass sheet
import { sb } from '../supabase.js';
import { $, copyText } from '../ui.js';
import { icon, brandIcon } from './icons.js';

const MOBILE_MAX_DIRECT = 5;

function badgeHtml(key, extraClass = '') {
  if (!key) return '';
  return `<span data-badge="${key}" class="hidden bg-red-500 text-white text-[10px] font-black leading-none px-1.5 py-0.5 rounded-full shadow-sm ${extraClass}"></span>`;
}

function renderNavIcon(t, cls = 'w-4 h-4') {
  return t.brand ? brandIcon(t.icon, 'text-base leading-none') : icon(t.icon, cls);
}

export function mountNav(visible, onSelect, { isMember = false } = {}) {
  const sidebar = $('sidebar');
  const mobileNav = $('mobileNav');
  const moreSheet = $('moreSheet');

  // 1. Desktop sidebar
  if (sidebar) {
    sidebar.innerHTML = `
      <div class="px-3 pt-2 pb-3 mb-1 border-b border-slate-100 flex items-center justify-between shrink-0">
        <span class="text-[11px] font-extrabold text-slate-400 tracking-wide">القائمة الرئيسية</span>
        <span class="w-1.5 h-1.5 rounded-full bg-tyadGreen"></span>
      </div>
      <nav class="flex flex-col gap-1 flex-1 overflow-y-auto no-scrollbar min-h-0" aria-label="التنقل الرئيسي">
        ${visible.map((t) => `
          <button type="button" data-t="${t.id}" class="sideBtn">
            <span class="sideBtn-icon">${renderNavIcon(t, 'w-4 h-4')}</span>
            <span class="sideBtn-label truncate">${t.label}</span>
            ${badgeHtml(t.badge, 'mr-auto shrink-0')}
          </button>
        `).join('')}
      </nav>
      <div class="mt-2 pt-2.5 border-t border-slate-100 flex flex-col gap-1 shrink-0" aria-label="إجراءات الحساب">
        ${!isMember ? `
          <button type="button" id="pushBtn" class="sideBtn hidden" title="الإشعارات" aria-label="الإشعارات"></button>
          <button type="button" data-action="copyLink" class="sideBtn" title="نسخ رابط الانخراط" aria-label="رابط الانخراط">
            <span class="sideBtn-icon">${icon('link', 'w-4 h-4')}</span>
            <span class="sideBtn-label truncate">رابط الانخراط</span>
          </button>
        ` : ''}
        <a href="/" class="sideBtn" title="العودة إلى الموقع" aria-label="الموقع">
          <span class="sideBtn-icon">${icon('home', 'w-4 h-4')}</span>
          <span class="sideBtn-label truncate">الموقع</span>
        </a>
        <button type="button" data-action="logout" class="sideBtn !text-red-600 hover:!bg-red-50" title="تسجيل الخروج" aria-label="تسجيل الخروج">
          <span class="sideBtn-icon !bg-red-50 !text-red-600">${icon('log-out', 'w-4 h-4')}</span>
          <span class="sideBtn-label truncate">تسجيل الخروج</span>
        </button>
      </div>
    `;
    sidebar.onclick = (e) => {
      const act = e.target.closest('[data-action]')?.dataset.action;
      if (act === 'copyLink') return copyText(location.origin + '/register');
      if (act === 'logout') return sb.auth.signOut();
      const b = e.target.closest('[data-t]');
      if (b) onSelect(b.dataset.t);
    };
  }

  // 2. Mobile Liquid Glass bottom bar (always include "المزيد" so account actions are reachable)
  const hasOverflow = visible.length > MOBILE_MAX_DIRECT;
  const direct = hasOverflow ? visible.slice(0, MOBILE_MAX_DIRECT - 1) : visible.slice(0, 4);
  const overflow = hasOverflow ? visible.slice(MOBILE_MAX_DIRECT - 1) : visible.slice(4);
  const overflowIds = new Set(overflow.map((t) => t.id));
  const overflowBadges = overflow.map((t) => t.badge).filter(Boolean);

  const openMore = () => {
    if (!moreSheet) return;
    moreSheet.classList.add('open');
    document.body.classList.add('overflow-hidden');
    mobileNav?.querySelector('[data-more]')?.setAttribute('aria-expanded', 'true');
  };
  const closeMore = () => {
    if (!moreSheet) return;
    moreSheet.classList.remove('open');
    document.body.classList.remove('overflow-hidden');
    mobileNav?.querySelector('[data-more]')?.setAttribute('aria-expanded', 'false');
  };

  if (mobileNav) {
    mobileNav.innerHTML = `
      <div class="liquid-glass-bar" role="tablist" aria-label="شريط التنقل">
        ${direct.map((t) => `
          <button type="button" data-t="${t.id}" class="glass-tab" role="tab">
            <span class="glass-tab-pill" aria-hidden="true"></span>
            <span class="glass-tab-icon relative">
              ${renderNavIcon(t, 'w-5 h-5')}
              ${badgeHtml(t.badge, 'glass-badge')}
            </span>
            <span class="glass-tab-label">${t.label}</span>
          </button>
        `).join('')}
        <button type="button" data-more class="glass-tab" aria-haspopup="dialog" aria-expanded="false">
          <span class="glass-tab-pill" aria-hidden="true"></span>
          <span class="glass-tab-icon relative">
            ${icon('menu', 'w-5 h-5')}
            <span data-more-dot class="hidden glass-badge-dot"></span>
          </span>
          <span class="glass-tab-label">المزيد</span>
        </button>
      </div>
    `;
    mobileNav.onclick = (e) => {
      const more = e.target.closest('[data-more]');
      if (more) {
        if (moreSheet?.classList.contains('open')) closeMore();
        else openMore();
        return;
      }
      const b = e.target.closest('[data-t]');
      if (b) {
        closeMore();
        onSelect(b.dataset.t);
      }
    };
  }

  // 3. Mobile "More" Liquid Glass sheet (overflow tabs + quick account actions)
  if (moreSheet) {
    moreSheet.innerHTML = `
      <div class="glass-sheet-backdrop" data-close></div>
      <div class="liquid-glass-sheet" role="dialog" aria-label="المزيد من الأقسام والإجراءات">
        <div class="glass-sheet-handle" aria-hidden="true"></div>
        <div class="flex items-center justify-between px-1 pb-3 mb-2 border-b border-slate-900/10">
          <h3 class="font-black text-tyadDark text-sm">${overflow.length ? 'أقسام أخرى' : 'إجراءات سريعة'}</h3>
          <button type="button" data-close aria-label="إغلاق" title="إغلاق" class="w-9 h-9 rounded-full bg-slate-900/5 hover:bg-slate-900/10 text-slate-600 flex items-center justify-center transition">
            ${icon('x', 'w-4 h-4')}
          </button>
        </div>
        ${overflow.length ? `
          <div class="grid grid-cols-2 gap-2.5 max-h-[42vh] overflow-y-auto no-scrollbar pb-3">
            ${overflow.map((t) => `
              <button type="button" data-t="${t.id}" class="glass-sheet-item">
                <span class="glass-sheet-icon">${renderNavIcon(t, 'w-4 h-4')}</span>
                <span class="text-xs font-extrabold text-right leading-snug flex-1">${t.label}</span>
                ${badgeHtml(t.badge, 'shrink-0')}
              </button>
            `).join('')}
          </div>
          <div class="border-t border-slate-900/10 pt-3"></div>
        ` : ''}
        <div class="grid grid-cols-2 gap-2">
          ${!isMember ? `
            <button type="button" data-action="push" class="glass-sheet-item hidden col-span-2" id="pushBtnMobile">
              <span class="glass-sheet-icon">${icon('bell', 'w-4 h-4')}</span>
              <span class="text-xs font-extrabold text-right flex-1">الإشعارات</span>
            </button>
            <button type="button" data-action="copyLink" class="glass-sheet-item">
              <span class="glass-sheet-icon">${icon('link', 'w-4 h-4')}</span>
              <span class="text-xs font-extrabold text-right flex-1">رابط الانخراط</span>
            </button>
          ` : ''}
          <a href="/" class="glass-sheet-item">
            <span class="glass-sheet-icon">${icon('home', 'w-4 h-4')}</span>
            <span class="text-xs font-extrabold text-right flex-1">الموقع</span>
          </a>
          <button type="button" data-action="logout" class="glass-sheet-item ${isMember ? '' : 'col-span-2'} !text-red-600">
            <span class="glass-sheet-icon !bg-red-500/10 !text-red-600">${icon('log-out', 'w-4 h-4')}</span>
            <span class="text-xs font-extrabold text-right flex-1">تسجيل الخروج</span>
          </button>
        </div>
      </div>
    `;
    moreSheet.onclick = (e) => {
      if (e.target.closest('[data-close]')) { closeMore(); return; }
      const act = e.target.closest('[data-action]')?.dataset.action;
      if (act === 'copyLink') { closeMore(); return copyText(location.origin + '/register'); }
      if (act === 'logout') { closeMore(); return sb.auth.signOut(); }
      if (act === 'push') { closeMore(); return $('pushBtn')?.click(); }
      const b = e.target.closest('[data-t]');
      if (b) {
        closeMore();
        onSelect(b.dataset.t);
      }
    };
  }

  function setActive(id) {
    document.querySelectorAll('[data-t]').forEach((b) => {
      b.classList.toggle('on', b.dataset.t === id);
    });
    const moreBtn = mobileNav?.querySelector('[data-more]');
    if (moreBtn) {
      moreBtn.classList.toggle('on', overflowIds.has(id));
    }
  }

  function setBadge(key, count) {
    const n = Number(count) || 0;
    document.querySelectorAll(`[data-badge="${key}"]`).forEach((el) => {
      el.textContent = n;
      el.classList.toggle('hidden', !n);
    });
    const dot = mobileNav?.querySelector('[data-more-dot]');
    if (dot && overflowBadges.length) {
      const anyOverflow = overflowBadges.some((bk) => {
        const el = moreSheet?.querySelector(`[data-badge="${bk}"]`);
        return el && !el.classList.contains('hidden');
      });
      dot.classList.toggle('hidden', !anyOverflow);
    }
  }

  return { setActive, setBadge };
}
