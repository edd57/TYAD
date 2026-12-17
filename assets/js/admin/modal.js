export function modal(html, size = 'max-w-lg') {
  const o = document.createElement('div');
  o.className = 'fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto';
  o.innerHTML = `<div class="bg-white rounded-2xl ${size} w-full p-5 shadow-2xl my-6 relative">
    <button data-close aria-label="إغلاق" class="absolute top-3 left-3 text-slate-400 hover:text-slate-700 text-xl"><i class="fa-solid fa-xmark"></i></button>${html}</div>`;
  const close = () => o.remove();
  o.addEventListener('mousedown', (e) => { if (e.target === o) close(); });
  o.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.body.append(o);
  return { el: o.firstElementChild, close };
}
