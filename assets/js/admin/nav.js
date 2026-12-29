// Shared navigation renderer for both Admin and Member panels:
// - Desktop (>= lg): sticky right sidebar (RTL inline-start)
// - Mobile (< lg): iOS Liquid Glass floating bottom tab bar + "المزيد" glass sheet
import { $ } from '../ui.js';
import { icon, brandIcon } from './icons.js';

const MOBILE_MAX_DIRECT = 5;

function badgeHtml(key, extraClass = '') {
  if (!key) return '';
  return `<span data-badge="${key}" class="hidden bg-red-500 text-white text-[10px] font-black leading-none px-1.5 py-0.5 rounded-full shadow-sm ${extraClass}"></span>`;
}

function renderNavIcon(t, cls = 'w-4 h-4') {
  return t.brand ? brandIcon(t.icon, 'text-base leading-none') : icon(t.icon, cls);
}

export function mountNav(visible, onSelect) {
  const sidebar = $('sidebar');
  const mobileNav = $('mobileNav');
  const moreSheet = $('moreSheet');

  // 1. Desktop sidebar
  if (sidebar) {
    sidebar.innerHTML = `
      <div class="px-3 pt-2 pb-3 mb-1 border-b border-slate-100 flex items-center justify-between">
        <span class="text-[11px] font-extrabold text-slate-400 tracking-wide">القائمة الرئيسية</span>
        <span class="w-1.5 h-1.5 rounded-full bg-tyadGreen"></span>
      </div>
      <nav class="flex flex-col gap-1" aria-label="التنقل الرئيسي">
        ${visible.map((t) => `
          <button type="button" data-t="${t.id}" class="sideBtn">
            <span class="sideBtn-icon">${renderNavIcon(t, 'w-4 h-4')}</span>
            <span class="sideBtn-label truncate">${t.label}</span>
            ${badgeHtml(t.badge, 'mr-auto shrink-0')}
          </button>
        `).join('')}
      </nav>
    `;
    sidebar.onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (b) onSelect(b.dataset.t);
    };
  }

  // 2. Mobile Liquid Glass bottom bar
  const hasMore = visible.length > MOBILE_MAX_DIRECT;
  const direct = hasMore ? visible.slice(0, MOBILE_MAX_DIRECT - 1) : visible;
  const overflow = hasMore ? visible.slice(MOBILE_MAX_DIRECT - 1) : [];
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
        ${hasMore ? `
          <button type="button" data-more class="glass-tab" aria-haspopup="dialog" aria-expanded="false">
            <span class="glass-tab-pill" aria-hidden="true"></span>
            <span class="glass-tab-icon relative">
              ${icon('menu', 'w-5 h-5')}
              <span data-more-dot class="hidden glass-badge-dot"></span>
            </span>
            <span class="glass-tab-label">المزيد</span>
          </button>
        ` : ''}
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

  // 3. Mobile "More" Liquid Glass sheet
  if (moreSheet) {
    if (hasMore) {
      moreSheet.innerHTML = `
        <div class="glass-sheet-backdrop" data-close></div>
        <div class="liquid-glass-sheet" role="dialog" aria-label="المزيد من الأقسام">
          <div class="glass-sheet-handle" aria-hidden="true"></div>
          <div class="flex items-center justify-between px-1 pb-3 mb-2 border-b border-slate-900/10">
            <h3 class="font-black text-tyadDark text-sm">أقسام أخرى</h3>
            <button type="button" data-close aria-label="إغلاق" title="إغلاق" class="w-9 h-9 rounded-full bg-slate-900/5 hover:bg-slate-900/10 text-slate-600 flex items-center justify-center transition">
              ${icon('x', 'w-4 h-4')}
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2.5 max-h-[55vh] overflow-y-auto no-scrollbar pb-1">
            ${overflow.map((t) => `
              <button type="button" data-t="${t.id}" class="glass-sheet-item">
                <span class="glass-sheet-icon">${renderNavIcon(t, 'w-4 h-4')}</span>
                <span class="text-xs font-extrabold text-right leading-snug flex-1">${t.label}</span>
                ${badgeHtml(t.badge, 'shrink-0')}
              </button>
            `).join('')}
          </div>
        </div>
      `;
      moreSheet.onclick = (e) => {
        if (e.target.closest('[data-close]')) { closeMore(); return; }
        const b = e.target.closest('[data-t]');
        if (b) {
          closeMore();
          onSelect(b.dataset.t);
        }
      };
    } else {
      moreSheet.innerHTML = '';
    }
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
    // Update dot on "More" button if any hidden tab has unread badge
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
