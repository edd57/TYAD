// Shared "time frame" filter: one selection (one or several years) used by the dashboard, members, donations,
// expenses and activities tabs, and by the general PDF report. The selection survives tab switches and reloads
// of the page and browser restarts (localStorage, on this device). Default: all years that have data.
import { toast } from '../ui.js';

const KEY = 'tyad_years';
export const curYear = () => new Date().getFullYear();

/** Year of a date or timestamp (date-only strings are read as-is, no time-zone shift). */
export const yearOf = (d) => {
  if (!d) return null;
  const s = String(d);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return +s.slice(0, 4);
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.getFullYear();
};

function load() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (Array.isArray(a)) { const ok = a.map(Number).filter((y) => Number.isInteger(y) && y > 1990 && y < 2200); if (ok.length) return [...new Set(ok)].sort((x, y) => x - y); }
  } catch { /* storage unavailable */ }
  return [curYear()];
}
const stored = (() => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } })();
const state = { sel: load(), known: new Set([curYear()]), auto: !stored };
const sel = () => (state.auto ? [...state.known].sort((a, b) => a - b) : state.sel);

const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state.sel)); } catch { /* ignore */ } };

export const getYears = () => [...sel()];
export const inYears = (d) => { const y = yearOf(d); return y !== null && sel().includes(y); };
export const registerYears = (dates) => { for (const d of dates) { const y = yearOf(d); if (y) state.known.add(y); } };

/** "2024" · "2020 – 2023" (consecutive) · "2020، 2022، 2024" */
export function yearsLabel(arr = sel()) {
  const a = [...arr].sort((x, y) => x - y);
  if (a.length <= 1) return String(a[0] ?? curYear());
  const consecutive = a.every((y, i) => i === 0 || y === a[i - 1] + 1);
  return consecutive ? `${a[0]} – ${a[a.length - 1]}` : a.join('، ');
}

/**
 * Renders ONE field into `host`: the selected years are tags with an x to remove them; clicking the field opens a
 * dropdown listing every available year (click to add / remove) plus "all years" and "current year" shortcuts.
 * Place `host` inside an existing card (it draws no card of its own).
 * Returns { refresh } — call it after registering years from freshly loaded data.
 */
export function mountYearBar(host, onChange) {
  host.innerHTML = `<div class="flex-column items-center gap-2" style="max-width:400px;>
    <span class="text-xs font-black text-tyadDark whitespace-nowrap shrink-0"><i class="fa-regular fa-calendar-days text-tyadBlue"></i> الفترة المعروضة:</span>
    <div class="relative flex-1 min-w-0 mt-2">
      <div data-field tabindex="0" role="combobox" aria-haspopup="listbox" aria-expanded="false" class="flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-2 py-1.5 cursor-pointer hover:border-tyadBlue focus:outline-none focus:border-tyadBlue">
        <div data-tags class="flex flex-wrap gap-1.5 flex-1 min-w-0"></div><i class="fa-solid fa-chevron-down text-xs text-slate-400 shrink-0"></i></div>
      <div data-menu role="listbox" aria-multiselectable="true" class="hidden absolute z-30 inset-x-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg p-2 max-h-72 overflow-auto"></div>
    </div></div>`;
  const field = host.querySelector('[data-field]'), tags = host.querySelector('[data-tags]'), menu = host.querySelector('[data-menu]');
  const allYears = () => [...new Set([...state.known, ...state.sel])].sort((a, b) => b - a);

  const draw = () => {
    const cur = sel();
    tags.innerHTML = [...cur].sort((a, b) => a - b).map((y) => `<span class="inline-flex items-center gap-1 bg-tyadBlue text-white text-xs font-black pl-1 pr-2.5 py-1 rounded-lg">${y}<button type="button" data-rm="${y}" aria-label="إزالة ${y}" class="w-4 h-4 rounded flex items-center justify-center hover:bg-white/25"><i class="fa-solid fa-xmark text-[10px]"></i></button></span>`).join('')
      || '<span class="text-xs text-slate-400 px-1">اختر سنة...</span>';
    menu.innerHTML = allYears().map((y) => { const on = cur.includes(y);
      return `<button type="button" role="option" aria-selected="${on}" data-y="${y}" class="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold ${on ? 'bg-blue-50 text-tyadBlue' : 'text-slate-700 hover:bg-slate-50'}"><span>${y}</span>${on ? '<i class="fa-solid fa-check text-xs"></i>' : ''}</button>`; }).join('')
      + `<div class="flex gap-1.5 pt-2 mt-1 border-t border-slate-100"><button type="button" data-all class="btn !py-1 !px-2.5 text-[11px] bg-slate-100 text-slate-700 flex-1">كل السنوات</button><button type="button" data-cur class="btn !py-1 !px-2.5 text-[11px] bg-slate-100 text-slate-700 flex-1">السنة الحالية</button></div>`;
  };
  const setMenu = (open) => { menu.classList.toggle('hidden', !open); field.setAttribute('aria-expanded', String(open)); };
  const isOpen = () => !menu.classList.contains('hidden');
  const set = (arr) => { state.auto = false; state.sel = [...new Set(arr)].sort((a, b) => a - b); save(); draw(); onChange?.(); };
  const toggle = (y) => {
    const cur = sel();
    if (!cur.includes(y)) return set([...cur, y]);
    if (cur.length === 1) return toast('يجب اختيار سنة واحدة على الأقل', 'err');
    set(cur.filter((x) => x !== y));
  };

  host.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { e.stopPropagation(); return toggle(+rm.dataset.rm); }
    const y = e.target.closest('[data-y]'); if (y) return toggle(+y.dataset.y);
    if (e.target.closest('[data-all]')) return set(allYears());
    if (e.target.closest('[data-cur]')) { set([curYear()]); return setMenu(false); }
    if (e.target.closest('[data-field]')) setMenu(!isOpen());
  });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setMenu(true); }
    if (e.key === 'Escape') setMenu(false);
  });
  document.addEventListener('click', (e) => { if (isOpen() && !e.composedPath().includes(host)) setMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  draw();
  return { refresh: draw };
}

// Short form for file and archive names: 2020/23 when no year is missing, otherwise every year.
export function yearsShort(arr = sel()) {
  const a = arr.map(Number).sort((x, y) => x - y);
  const noGap = a.length > 1 && a.every((y, i) => !i || y === a[i - 1] + 1);
  return noGap ? `${a[0]}/${String(a[a.length - 1]).slice(-2)}` : a.join('-') || String(curYear());
}
// "/" is not allowed inside a file name
export const yearsFile = (arr) => yearsShort(arr).replace('/', '-');
