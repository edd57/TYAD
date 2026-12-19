import { sb } from './supabase.js';
import { $, esc, fmtDate } from './ui.js';
import { initSite } from './site.js';

const s = await initSite();
$('aboutText').textContent = s.about_text || '';

const [board, acts, dons] = await Promise.all([
  sb.from('board_members').select('*').order('board_order'),
  sb.from('activities').select('*').order('created_at', { ascending: false }).limit(6),
  s.show_donations && s.donations_enabled !== false
    ? sb.from('public_donations').select('*').order('donated_at', { ascending: false }).limit(8)
    : Promise.resolve({ data: [] }),
]);

if (board.data?.length) {
  $('boardSection').classList.remove('hidden');
  $('boardGrid').innerHTML = board.data.map((m) => `
    <div class="card text-center !p-4">
      <div class="w-16 h-16 mx-auto rounded-full overflow-hidden bg-blue-50 border-2 border-tyadBlue/20 flex items-center justify-center text-xl font-black text-tyadBlue mb-2">
        ${m.photo_url ? `<img src="${esc(m.photo_url)}" class="w-full h-full object-cover" alt="">` : esc(m.full_name[0])}</div>
      <p class="font-extrabold text-tyadDark text-sm">${esc(m.full_name)}</p>
      <span class="inline-block mt-1 text-[11px] font-bold bg-green-100 text-tyadGreen px-2 py-0.5 rounded-md">${esc(m.board_position)}</span>
    </div>`).join('');
}
const photosOf = (a) => (a.photos?.length ? a.photos : a.photo_url ? [a.photo_url] : []);
if (acts.data?.length) {
  $('actSection').classList.remove('hidden');
  $('actGrid').innerHTML = acts.data.map((a, i) => `
    <article class="card !p-0 overflow-hidden cursor-pointer hover:shadow-lg transition" data-act="${i}">
      <div class="relative">${a.photo_url ? `<img src="${esc(a.photo_url)}" class="w-full h-44 object-cover" alt="" loading="lazy">` : ''}${photosOf(a).length > 1 ? `<span class="absolute bottom-2 left-2 bg-black/60 text-white text-[11px] font-bold px-2 py-0.5 rounded-md"><i class="fa-regular fa-images"></i> ${photosOf(a).length}</span>` : ''}</div>
      <div class="p-4"><h3 class="font-extrabold text-tyadDark">${esc(a.title)}</h3><p class="text-xs text-slate-600 mt-1 leading-relaxed line-clamp-3">${esc(a.description)}</p>
      <p class="text-[10px] text-slate-400 mt-2">${fmtDate(a.activity_date || a.created_at)}${a.location ? ' • ' + esc(a.location) : ''}</p>
      <span class="text-[11px] font-bold text-tyadBlue">عرض التفاصيل <i class="fa-solid fa-arrow-left"></i></span></div></article>`).join('');
  $('actGrid').onclick = (e) => {
    const c = e.target.closest('[data-act]'); if (!c) return; const a = acts.data[+c.dataset.act], ph = photosOf(a);
    const o = document.createElement('div'); o.className = 'fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-start justify-center p-3 overflow-y-auto';
    o.innerHTML = `<div class="bg-white rounded-2xl max-w-2xl w-full my-6 relative overflow-hidden shadow-2xl" dir="rtl">
      <button data-x class="absolute top-3 left-3 z-10 w-9 h-9 rounded-full bg-black/50 text-white"><i class="fa-solid fa-xmark"></i></button>
      ${ph.length ? `<img id="big" src="${esc(ph[0])}" class="w-full max-h-[55vh] object-contain bg-slate-100" alt="">` : ''}
      ${ph.length > 1 ? `<div class="flex gap-2 p-3 overflow-x-auto bg-slate-50">${ph.map((u, i) => `<img src="${esc(u)}" data-th="${i}" class="w-16 h-16 rounded-lg object-cover cursor-pointer border-2 ${i ? 'border-transparent' : 'border-tyadBlue'}" alt="">`).join('')}</div>` : ''}
      <div class="p-5"><h3 class="text-xl font-black text-tyadDark leading-snug">${esc(a.title)}</h3>
        <p class="text-xs text-slate-500 mt-1"><i class="fa-regular fa-calendar"></i> ${fmtDate(a.activity_date || a.created_at)}${a.location ? ` &nbsp;•&nbsp; <i class="fa-solid fa-location-dot"></i> ${esc(a.location)}` : ''}</p>
        ${a.description ? `<p class="mt-3 font-bold text-slate-700 leading-relaxed">${esc(a.description)}</p>` : ''}
        ${a.details ? `<p class="mt-3 text-sm text-slate-600 leading-loose whitespace-pre-line">${esc(a.details)}</p>` : ''}</div></div>`;
    o.onclick = (ev) => {
      if (ev.target === o || ev.target.closest('[data-x]')) return o.remove();
      const t = ev.target.closest('[data-th]'); if (!t) return;
      o.querySelector('#big').src = ph[+t.dataset.th]; o.querySelectorAll('[data-th]').forEach((x) => x.classList.toggle('border-tyadBlue', x === t)); o.querySelectorAll('[data-th]').forEach((x) => x.classList.toggle('border-transparent', x !== t));
    };
    document.body.append(o);
  };
}
if (dons.data?.length) {
  $('donSection').classList.remove('hidden');
  $('donList').innerHTML = dons.data.map((d) => `
    <div class="py-2.5 flex items-center justify-between gap-3 text-sm">
    <div class="min-w-0"><b class="text-tyadDark">${esc(d.display_name || 'فاعل خير')}</b>${d.message ? `<p class="text-xs text-slate-500 truncate">${esc(d.message)}</p>` : ''}${d.details ? `<p class="text-xs text-slate-600 mt-0.5">${esc(d.details)}</p>` : ''}</div>      <div class="text-left shrink-0">${d.kind === 'in_kind' ? `<b class="text-tyadGreen"><i class="fa-solid fa-gift"></i> ${esc(d.item)}</b>` : `<b class="text-tyadGreen">${Number(d.amount)} د.م</b>`}<p class="text-[10px] text-slate-400">${fmtDate(d.donated_at || d.created_at)}</p></div>
    </div>`).join('');
}
