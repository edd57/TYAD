// Shared public header/footer (single source for every public page).
// The chrome is rendered synchronously (no network wait); branding/socials/auth fill in afterwards.
import { $, esc, loadSettings, applyBrand } from './ui.js';
import { sb } from './supabase.js';

const NAV = [['/', 'الرئيسية'], ['/register', 'مكتب الانخراط'], ['/ideas', 'الأفكار']];
const DEFAULT = { name: 'جمعية شباب تسيرة للتنمية', address: '' };
const CACHE = 'tyad_settings';
const ADMIN_PATH = '/admin'; // Adjust if your admin page uses a different route or filename

function renderChrome() {
  const path = location.pathname.replace(/\.html$/, '') || '/';
  $('site-header').innerHTML = `
  <header class="tyad-gradient text-white shadow-lg relative">
    <div class="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
      <a href="/" class="flex items-center gap-3 min-w-0">
        <div data-logo class="w-11 h-11 bg-white rounded-xl p-1 shrink-0 flex items-center justify-center shadow"></div>
        <span data-assoc-name class="font-black text-sm sm:text-base truncate"></span>
      </a>
      <nav class="hidden md:flex items-center gap-1 text-sm font-bold">
        ${NAV.map(([h, l]) => `<a href="${h}" class="px-3 py-2 rounded-lg hover:bg-white/15 ${path === h ? 'bg-white/20' : ''}">${l}</a>`).join('')}
      </nav>
      <div id="authBtn">${loginButtonHtml()}</div>
    </div>
    <div class="tyad-bar h-1 w-full"></div>
  </header>`;
  $('site-footer').innerHTML = `
  <footer class="mt-12 bg-tyadDark text-blue-100 text-xs">
    <div class="tyad-bar h-1"></div>
    <div class="max-w-6xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-right">
      <div><b data-assoc-name class="text-white"></b><p data-assoc-address class="opacity-80"></p></div>
      <div id="footerSocial" class="flex gap-2"></div>
      <p class="opacity-70">© ${new Date().getFullYear()} TYAD</p>
    </div>
  </footer>`;
}

function loginButtonHtml() {
  return `<a href="/login" class="shrink-0 bg-white/15 hover:bg-white/25 border border-white/25 text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl flex items-center gap-2">
    <i class="fa-solid fa-right-to-bracket"></i><span>تسجيل الدخول</span></a>`;
}

function adminButtonHtml() {
  return `<a href="/login" class="shrink-0 bg-white/15 hover:bg-white/25 border border-white/25 text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl flex items-center gap-2">
    <i class="fa-solid fa-right-to-bracket"></i><span>دخول</span></a>`;
}


async function syncAuthButton() {
  const slot = $('authBtn');
  if (!slot) return;
  try {
    const { data: { session } } = await sb.auth.getSession();
    slot.innerHTML = session?.user ? adminButtonHtml() : loginButtonHtml();
  } catch {
    slot.innerHTML = loginButtonHtml();
  }
}

function fillSocial(s) {
  $('footerSocial').innerHTML =
    (s.whatsapp_group ? `<a target="_blank" rel="noopener" href="${esc(s.whatsapp_group)}" class="bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg font-bold"><i class="fa-brands fa-whatsapp"></i> واتساب</a>` : '') +
    (s.facebook_page ? `<a target="_blank" rel="noopener" href="${esc(s.facebook_page)}" class="bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg font-bold"><i class="fa-brands fa-facebook"></i> فيسبوك</a>` : '');
}

export async function initSite() {
  renderChrome();
  syncAuthButton();
  sb.auth.onAuthStateChange((_event, session) => {
    const slot = $('authBtn');
    if (slot) slot.innerHTML = session?.user ? adminButtonHtml() : loginButtonHtml();
  });

  let first = DEFAULT;
  try { first = JSON.parse(localStorage.getItem(CACHE)) || DEFAULT; } catch {}
  applyBrand(first); fillSocial(first);
  const s = await loadSettings();
  applyBrand(s); fillSocial(s);
  try { localStorage.setItem(CACHE, JSON.stringify(s)); } catch {}
  return s;
}
