// Shared "time frame" filter: one selection (one or several years) used by the dashboard, members, donations,
// expenses and activities tabs, and by the general PDF report. The selection survives tab switches and reloads
// of the page within the same browser session. Default: the current year.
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
    const a = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (Array.isArray(a)) { const ok = a.map(Number).filter((y) => Number.isInteger(y) && y > 1990 && y < 2200); if (ok.length) return [...new Set(ok)].sort((x, y) => x - y); }
  } catch { /* storage unavailable */ }
  return [curYear()];
}
const stored = (() => { try { return sessionStorage.getItem(KEY) !== null; } catch { return false; } })();
const state = { sel: load(), known: new Set([curYear()]), auto: !stored };
const sel = () => (state.auto ? [...state.known].sort((a, b) => a - b) : state.sel);

const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(state.sel)); } catch { /* ignore */ } };

export const getYears = () => [...sel()];
export const inYears = (d) => { const y = yearOf(d); return y !== null && sel().includes(y); };
export const registerYears = (dates) => { for (const d of dates) { const y = yearOf(d); if (y) state.known.add(y); } };

/** "2024" · "2020 – 2023" (consecutive) · "2020، 2022، 2024" */
export function yearsLabel(arr = state.sel) {
  const a = [...arr].sort((x, y) => x - y);
  if (a.length <= 1) return String(a[0] ?? curYear());
  const consecutive = a.every((y, i) => i === 0 || y === a[i - 1] + 1);
  return consecutive ? `${a[0]} – ${a[a.length - 1]}` : a.join('، ');
}

/**
 * Renders the year chips into `host`. Clicking a chip adds/removes that year (several can be selected),
 * "كل السنوات" selects everything that has data, "السنة الحالية" goes back to the default.
 * Returns { refresh } — call it after registering years from freshly loaded data.
 */
export function mountYearBar(host, onChange) {
  host.innerHTML = `<div class="card !p-3 flex flex-wrap items-center gap-2">
    <span class="text-xs font-black text-tyadDark"><i class="fa-regular fa-calendar-days text-tyadBlue"></i> الفترة المعروضة:</span>
    <div data-chips class="flex flex-wrap gap-1.5"></div>
    <div class="mr-auto flex flex-wrap gap-1.5">
      <button type="button" data-all class="btn !py-1 !px-2.5 text-[11px] bg-slate-100 text-slate-700">كل السنوات</button>
      <button type="button" data-cur class="btn !py-1 !px-2.5 text-[11px] bg-slate-100 text-slate-700">السنة الحالية</button>
    </div></div>`;
  const chips = host.querySelector('[data-chips]');

  const draw = () => {
    const all = [...new Set([...state.known, ...state.sel])].sort((a, b) => b - a);
    chips.innerHTML = all.map((y) => {
      const on = sel().includes(y);
      return `<button type="button" data-y="${y}" aria-pressed="${on}" class="px-3 py-1 rounded-lg text-xs font-black border transition ${on ? 'bg-tyadBlue text-white border-tyadBlue' : 'bg-white text-slate-600 border-slate-200 hover:border-tyadBlue'}">${y}</button>`;
    }).join('');
  };
  const set = (arr) => { state.auto = false; state.sel = [...new Set(arr)].sort((a, b) => a - b); save(); draw(); onChange?.(); };

  host.onclick = (e) => {
    const c = e.target.closest('[data-y]');
    if (c) {
      const y = +c.dataset.y, cur = sel();
      if (cur.includes(y)) {
        if (cur.length === 1) return toast('يجب اختيار سنة واحدة على الأقل', 'err');
        return set(cur.filter((x) => x !== y));
      }
      return set([...cur, y]);
    }
    if (e.target.closest('[data-all]')) return set([...state.known, ...state.sel]);
    if (e.target.closest('[data-cur]')) return set([curYear()]);
  };
  draw();
  return { refresh: draw };
}
