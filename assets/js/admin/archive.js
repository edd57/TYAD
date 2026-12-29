// Archive tab: every saved document, organised by type and year.
import { sb } from '../supabase.js';
import { esc, toast, fmtDate, downloadUrl } from '../ui.js';
import { CATEGORIES } from './archive-save.js';
import { badge, actBtn, pageHeader, toolbar, renderDataList, detailModal, loadingState, errorState } from './ds.js';

export function mount(el, ctx) {
  const canDelete = ['president', 'site_admin'].includes(ctx.me.role);
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    ${toolbar({
      searchId: 's',
      searchPlaceholder: 'بحث في عنوان الوثيقة...',
      filtersHtml: `<select id="y" class="inp lg:!w-auto"></select>`,
      extraTopHtml: `<div id="cats" class="flex flex-wrap gap-1.5 pb-3 border-b border-slate-100"></div>`,
    })}
    <div id="listHost">${loadingState('جارٍ تحميل الأرشيف...')}</div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let rows = [], cat = '', loaded = false, sort = { key: 'doc_date', dir: 'desc' };
  const year = (r) => r.doc_date.slice(0, 4);

  const COLUMNS = [
    { key: 'doc_date', label: 'التاريخ', sortKey: 'doc_date', nowrap: true, render: (r) => `<span class="text-xs text-slate-500">${fmtDate(r.doc_date)}</span>` },
    { key: 'title', label: 'الوثيقة', sortKey: 'title', hideOnCard: true, render: (r) => `<div class="font-bold text-tyadDark line-clamp-2 break-words min-w-[10rem]" title="${esc(r.title)}">${esc(r.title)}</div>` },
    { key: 'category', label: 'النوع', sortKey: 'category', nowrap: true, hideOnCard: true, render: (r) => badge(CATEGORIES[r.category] || r.category, 'blue') },
    { key: 'created_by', label: 'حفظها', sortKey: 'created_by_name', nowrap: true, render: (r) => `<span class="text-xs text-slate-600">${esc(r.created_by_name || '—')}</span>` },
  ];

  const renderActions = () => `<div class="inline-flex items-center gap-1">
    ${actBtn('view', { attrs: 'data-open', title: 'فتح الوثيقة' })}
    ${actBtn('download', { attrs: 'data-dl', title: 'تحميل الوثيقة' })}
    ${canDelete ? actBtn('delete', { attrs: 'data-del', title: 'حذف من الأرشيف' }) : ''}
  </div>`;

  function filtered() {
    const y = q('#y').value, t = q('#s').value.trim().toLowerCase(), dir = sort.dir === 'asc' ? 1 : -1;
    return rows
      .filter((r) => (!y || year(r) === y) && (!cat || r.category === cat) && (!t || r.title.toLowerCase().includes(t)))
      .sort((a, b) => {
        const va = String(a[sort.key] || ''), vb = String(b[sort.key] || '');
        return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
      });
  }

  function render() {
    const y = q('#y').value;
    const inYear = rows.filter((r) => !y || year(r) === y);

    q('#headHost').innerHTML = pageHeader({
      iconName: 'archive',
      title: 'أرشيف الوثائق',
      subtitle: 'جميع التقارير والوثائق المحفوظة منظمة حسب النوع والسنة',
      countHtml: badge(`${inYear.length} وثيقة`, 'blue'),
    });

    q('#cats').innerHTML = [['', 'الكل'], ...Object.entries(CATEGORIES).filter(([k]) => rows.some((r) => r.category === k))]
      .map(([k, l]) => `<button type="button" data-c="${k}" class="btn !py-1.5 !px-3 text-xs ${k === cat ? 'btn-add' : 'btn-secondary'}">${l} (${inYear.filter((r) => !k || r.category === k).length})</button>`).join('');

    renderDataList(q('#listHost'), {
      items: filtered(),
      columns: COLUMNS,
      sort,
      clickable: true,
      renderActions,
      cardHeader: (r) => ({
        title: esc(r.title),
        subtitle: fmtDate(r.doc_date),
        badge: badge(CATEGORIES[r.category] || r.category, 'blue'),
      }),
      empty: {
        iconName: 'archive',
        title: 'لا توجد وثائق',
        hint: 'بعد إنشاء أي وثيقة اضغط «حفظ في الأرشيف» لتظهر هنا.',
      },
    });
  }

  async function openDoc(r, isDownload) {
    const win = !isDownload ? window.open('', '_blank') : null;
    const { data, error } = await sb.storage.from('archive').createSignedUrl(r.path, 300);
    if (error) { win?.close(); return toast(error.message, 'err'); }
    if (win) win.location = data.signedUrl;
    else downloadUrl(data.signedUrl, `${r.title.replace(/[\\/:*?"<>|]/g, '-')}.${r.path.split('.').pop()}`);
  }

  function openDetails(r) {
    const { el: dEl, close } = detailModal({
      title: esc(r.title),
      subtitle: fmtDate(r.doc_date),
      badges: badge(CATEGORIES[r.category] || r.category, 'blue'),
      sections: [
        {
          title: 'معلومات الوثيقة', icon: 'archive',
          fields: [
            ['النوع', esc(CATEGORIES[r.category] || r.category)],
            ['تاريخ الوثيقة', fmtDate(r.doc_date)],
            ['حفظها', esc(r.created_by_name || '—')],
          ],
        },
      ],
      footerHtml: `
        <button type="button" data-open class="btn btn-add flex-1">فتح الوثيقة</button>
        <button type="button" data-dl class="btn btn-secondary">تحميل</button>
        <button type="button" data-close class="btn btn-secondary">إغلاق</button>`,
    });
    dEl.onclick = (e) => {
      if (e.target.closest('[data-open]')) { close(); openDoc(r, false); }
      if (e.target.closest('[data-dl]')) { close(); openDoc(r, true); }
    };
  }

  async function show() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل الأرشيف...');
    let all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('archive_docs').select('*').order('doc_date', { ascending: false }).order('created_at', { ascending: false }).range(from, from + 999);
      if (error) { q('#listHost').innerHTML = errorState(error.message, 'data-retry'); return toast(error.message, 'err'); }
      all = all.concat(data); if (data.length < 1000) break;
    }
    rows = all; loaded = true;
    const y = q('#y').value;
    q('#y').innerHTML = '<option value="">كل السنوات</option>' + [...new Set(rows.map(year))].sort().reverse().map((v) => `<option>${v}</option>`).join('');
    q('#y').value = y; if (q('#y').selectedIndex < 0) q('#y').value = '';
    render();
  }

  q('#s').oninput = render; q('#y').onchange = render;
  q('#cats').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { cat = b.dataset.c; render(); } };
  q('#listHost').onclick = async (e) => {
    if (e.target.closest('[data-retry]')) return show();
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); return; }
    const holder = e.target.closest('[data-id]'); if (!holder) return;
    const r = rows.find((x) => x.id === holder.dataset.id); if (!r) return;
    if (e.target.closest('[data-del]')) {
      if (!confirm('حذف هذه الوثيقة من الأرشيف نهائياً؟')) return;
      const f = await sb.storage.from('archive').remove([r.path]);
      if (f.error) return toast(f.error.message, 'err');
      const { error } = await sb.from('archive_docs').delete().eq('id', r.id);
      if (error) return toast(error.message, 'err');
      toast('تم الحذف'); return show();
    }
    if (e.target.closest('[data-open]')) return openDoc(r, false);
    if (e.target.closest('[data-dl]')) return openDoc(r, true);
    if (e.target.closest('[data-row]') && !e.target.closest('[data-no-row]')) openDetails(r);
  };
  return { show };
}
