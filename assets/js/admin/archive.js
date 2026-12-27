// Archive tab: every saved document, organised by type and year.
import { sb } from '../supabase.js';
import { esc, toast, fmtDate, downloadUrl } from '../ui.js';
import { CATEGORIES } from './archive-save.js';

export function mount(el, ctx) {
  const canDelete = ['president', 'site_admin'].includes(ctx.me.role);
  el.innerHTML = `<div class="space-y-4">
    <div class="card space-y-3"><h2 class="font-black text-tyadDark"><i class="fa-solid fa-box-archive"></i> أرشيف الوثائق</h2>
      <div id="cats" class="flex flex-wrap gap-2"></div>
      <div class="flex flex-wrap gap-2"><input id="s" class="inp !w-56" placeholder="بحث في العنوان"><select id="y" class="inp !w-auto"></select></div></div>
    <div class="bg-white rounded-2xl border overflow-x-auto"><table class="w-full text-right text-sm"><thead class="bg-slate-50 text-slate-600"><tr><th class="p-3">التاريخ</th><th class="p-3">الوثيقة</th><th class="p-3 hidden sm:table-cell">النوع</th><th class="p-3 hidden sm:table-cell">حفظها</th><th></th></tr></thead><tbody id="body" class="divide-y"></tbody></table></div></div>`;
  const q = (s) => el.querySelector(s);
  let rows = [], cat = '';
  const year = (r) => r.doc_date.slice(0, 4);

  function render() {
    const y = q('#y').value, t = q('#s').value.trim().toLowerCase();
    const inYear = rows.filter((r) => !y || year(r) === y);
    q('#cats').innerHTML = [['', 'الكل'], ...Object.entries(CATEGORIES).filter(([k]) => rows.some((r) => r.category === k))]
      .map(([k, l]) => `<button data-c="${k}" class="btn ${k === cat ? 'btn-add' : 'btn-secondary'}">${l} (${inYear.filter((r) => !k || r.category === k).length})</button>`).join('');
    q('#body').innerHTML = inYear.filter((r) => (!cat || r.category === cat) && (!t || r.title.toLowerCase().includes(t))).map((r) => `<tr data-id="${r.id}">
      <td class="p-3 text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.doc_date)}</td><td class="p-3 font-bold text-tyadDark w-full"><div class="line-clamp-2 whitespace-normal break-words min-w-[8rem]" title="${esc(r.title)}">${esc(r.title)}</div></td>
      <td class="p-3 text-xs hidden sm:table-cell">${CATEGORIES[r.category]}</td><td class="p-3 text-xs hidden sm:table-cell">${esc(r.created_by_name || '—')}</td>
      <td class="p-3 whitespace-nowrap"><button data-open title="فتح" aria-label="فتح" class="px-2 py-1.5 rounded-lg bg-slate-100"><i class="fa-solid fa-eye"></i></button>
        <button data-dl title="تحميل" aria-label="تحميل" class="px-2 py-1.5 rounded-lg bg-slate-100"><i class="fa-solid fa-download"></i></button>
        ${canDelete ? '<button data-del title="حذف" aria-label="حذف" class="px-2 py-1.5 rounded-lg bg-red-50 text-red-600"><i class="fa-solid fa-trash"></i></button>' : ''}</td></tr>`).join('')
      || '<tr><td colspan="5" class="p-10 text-center text-slate-400 font-bold">لا توجد وثائق. بعد إنشاء أي وثيقة اضغط «حفظ في الأرشيف»</td></tr>';
  }

  async function show() {
    let all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('archive_docs').select('*').order('doc_date', { ascending: false }).order('created_at', { ascending: false }).range(from, from + 999);
      if (error) return toast(error.message, 'err');
      all = all.concat(data); if (data.length < 1000) break;
    }
    rows = all;
    const y = q('#y').value;
    q('#y').innerHTML = '<option value="">كل السنوات</option>' + [...new Set(rows.map(year))].sort().reverse().map((v) => `<option>${v}</option>`).join('');
    q('#y').value = y; if (q('#y').selectedIndex < 0) q('#y').value = '';
    render();
  }

  q('#s').oninput = render; q('#y').onchange = render;
  q('#cats').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { cat = b.dataset.c; render(); } };
  q('#body').onclick = async (e) => {
    const b = e.target.closest('button'), r = rows.find((x) => x.id === e.target.closest('tr')?.dataset.id);
    if (!b || !r) return;
    if ('del' in b.dataset) {
      if (!confirm('حذف هذه الوثيقة من الأرشيف نهائياً؟')) return;
      const f = await sb.storage.from('archive').remove([r.path]);
      if (f.error) return toast(f.error.message, 'err');
      const { error } = await sb.from('archive_docs').delete().eq('id', r.id);
      if (error) return toast(error.message, 'err');
      toast('تم الحذف'); return show();
    }
    const win = 'open' in b.dataset ? window.open('', '_blank') : null;   // opened during the tap, so it is not blocked
    const { data, error } = await sb.storage.from('archive').createSignedUrl(r.path, 300);
    if (error) { win?.close(); return toast(error.message, 'err'); }
    if (win) win.location = data.signedUrl;
    else downloadUrl(data.signedUrl, `${r.title.replace(/[\\/:*?"<>|]/g, '-')}.${r.path.split('.').pop()}`);
  };
  return { show };
}
