import { icon } from './icons.js';

export function modal(html, size = 'max-w-lg') {
  const o = document.createElement('div');
  o.className = 'fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto';
  o.innerHTML = `<div class="bg-white rounded-2xl ${size} w-full p-5 shadow-2xl my-6 relative border border-slate-100">
    <button type="button" data-close aria-label="إغلاق" title="إغلاق" class="absolute top-3 left-3 w-9 h-9 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition">${icon('x', 'w-5 h-5')}</button>${html}</div>`;
  const close = () => o.remove();
  o.addEventListener('mousedown', (e) => { if (e.target === o) close(); });
  o.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.body.append(o);
  return { el: o.firstElementChild, close };
}
