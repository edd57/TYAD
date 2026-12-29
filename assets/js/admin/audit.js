import { sb } from '../supabase.js';
import { esc, toast, fmtDateTime } from '../ui.js';
import { badge, toolBtn, pageHeader, toolbar, renderDataList, detailModal, loadingState, errorState } from './ds.js';

const ACT = {
  INSERT: ['إضافة', 'green'],
  UPDATE: ['تعديل', 'blue'],
  DELETE: ['حذف', 'red'],
  CREATE_ACCOUNT: ['إنشاء حساب', 'indigo'],
  MEMBER_CREATE: ['إنشاء حساب', 'indigo'],
  RESET_PASSWORD: ['تغيير كلمة مرور', 'amber'],
  MEMBER_RESET: ['تغيير كلمة مرور', 'amber'],
  DELETE_ACCOUNT: ['حذف حساب', 'red'],
};
const ENT = { members: 'منخرط', donations: 'تبرع', ideas: 'فكرة', activities: 'نشاط', settings: 'الإعدادات', profiles: 'حساب', expenses: 'مصروف', books: 'كتاب', archive_docs: 'وثيقة مؤرشفة' };
const KEY = { status: 'الحالة', paid: 'الأداء', full_name: 'الاسم', cin: 'CIN', phone: 'الهاتف', title: 'الصفة', board_position: 'المنصب', fee: 'الواجب', role: 'الدور', permissions: 'الصلاحيات', active: 'التفعيل', amount: 'المبلغ', show_donations: 'إظهار التبرعات', donations_enabled: 'تفعيل التبرعات', rib_enabled: 'RIB', name: 'الاسم', kind: 'النوع', item: 'التبرع العيني', donor_name: 'المتبرع', method: 'المصدر', purpose: 'سبب الصرف', note: 'ملاحظة', details: 'التفاصيل', spent_by: 'المنفذ', paid_at: 'تاريخ الأداء', donated_at: 'تاريخ التبرع', spent_at: 'تاريخ الصرف' };
const val = (v) => (v === null || v === undefined ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function changeItems(a, ch) {
  if (!ch || !Object.keys(ch).length) return [];
  return a === 'UPDATE'
    ? Object.entries(ch).filter(([k]) => !['photo_url', 'photos', 'receipt_url', 'logo', 'stamp', 'signature'].includes(k)).map(([k, [o, n]]) => [KEY[k] || k, `<span class="line-through text-slate-400">${esc(val(o))}</span> ← <b>${esc(val(n))}</b>`])
    : Object.entries(ch).map(([k, v]) => [KEY[k] || k, `<b>${esc(val(v))}</b>`]);
}

function detailsHtml(a, ch) {
  const items = changeItems(a, ch);
  if (!items.length) return '';
  return `<details class="mt-1" data-no-row><summary class="text-[11px] text-tyadBlue font-bold cursor-pointer">التفاصيل (${items.length})</summary><ul class="text-[11px] text-slate-600 mt-1 space-y-0.5 list-disc list-inside">${items.map(([k, v]) => `<li>${esc(k)}: ${v}</li>`).join('')}</ul></details>`;
}

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
    <div id="headHost"></div>
    ${toolbar({
      searchId: 'who',
      searchPlaceholder: 'بحث باسم المستخدم...',
      filtersHtml: `<select id="ent" class="inp lg:!w-auto"><option value="">كل الأنواع</option>${Object.entries(ENT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`,
      actionsHtml: toolBtn('refresh', { id: 'reload' }),
    })}
    <div id="listHost">${loadingState('جارٍ تحميل سجل العمليات...')}</div>
  </div>`;

  const q = (s) => el.querySelector(s);
  let rows = [], loaded = false, sort = { key: 'created_at', dir: 'desc' };

  const COLUMNS = [
    { key: 'created_at', label: 'الوقت', sortKey: 'created_at', nowrap: true, render: (r) => `<span class="text-xs text-slate-500">${fmtDateTime(r.created_at)}</span>` },
    { key: 'user_name', label: 'المستخدم', sortKey: 'user_name', nowrap: true, hideOnCard: true, render: (r) => `<b class="text-tyadDark">${esc(r.user_name || '—')}</b>` },
    { key: 'action', label: 'العملية', sortKey: 'action', nowrap: true, hideOnCard: true, render: (r) => { const [l, t] = ACT[r.action] || [r.action, 'slate']; return badge(l, t); } },
    { key: 'summary', label: 'العنصر', cardFull: true, render: (r) => `<div><span class="text-xs text-slate-400 font-bold">${esc(ENT[r.entity] || r.entity)}</span> <b class="text-slate-800">${esc(r.summary || '')}</b>${detailsHtml(r.action, r.changes)}</div>` },
  ];

  function filtered() {
    const w = q('#who').value.trim().toLowerCase(), dir = sort.dir === 'asc' ? 1 : -1;
    return rows
      .filter((r) => !w || (r.user_name || '').toLowerCase().includes(w))
      .sort((a, b) => {
        const va = String(a[sort.key] || ''), vb = String(b[sort.key] || '');
        return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
      });
  }

  function render() {
    const L = filtered();
    q('#headHost').innerHTML = pageHeader({
      iconName: 'history',
      title: 'سجل العمليات',
      subtitle: 'تتبع من فعل ماذا ومتى داخل لوحة الإدارة',
      countHtml: badge(`${L.length} عملية`, 'slate'),
    });

    renderDataList(q('#listHost'), {
      items: L,
      columns: COLUMNS,
      sort,
      clickable: true,
      cardHeader: (r) => {
        const [l, t] = ACT[r.action] || [r.action, 'slate'];
        return { title: esc(r.user_name || '—'), subtitle: fmtDateTime(r.created_at), badge: badge(l, t) };
      },
      empty: { iconName: 'history', title: 'لا توجد عمليات مطابقة' },
    });
  }

  function openDetails(r) {
    const [l, t] = ACT[r.action] || [r.action, 'slate'];
    const items = changeItems(r.action, r.changes);
    detailModal({
      title: esc(r.summary || ENT[r.entity] || r.entity),
      subtitle: fmtDateTime(r.created_at),
      badges: `${badge(l, t)}${badge(ENT[r.entity] || r.entity, 'slate')}`,
      sections: [
        { title: 'تفاصيل العملية', icon: 'history', fields: [['المستخدم', esc(r.user_name || '—')], ['الوقت', fmtDateTime(r.created_at)]] },
        ...(items.length ? [{ title: 'التغييرات المسجلة', icon: 'file-text', fields: items.map(([k, v]) => [k, v, true]) }] : []),
      ],
    });
  }

  async function show() {
    if (!loaded) q('#listHost').innerHTML = loadingState('جارٍ تحميل سجل العمليات...');
    let query = sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300);
    if (q('#ent').value) query = query.eq('entity', q('#ent').value);
    const { data, error } = await query;
    if (error) { q('#listHost').innerHTML = errorState(error.message, 'data-retry'); return toast(error.message, 'err'); }
    rows = data; loaded = true;
    render();
  }

  q('#listHost').onclick = (e) => {
    if (e.target.closest('[data-retry]')) return show();
    const sbBtn = e.target.closest('[data-sort]');
    if (sbBtn) { const k = sbBtn.dataset.sort; sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' }; render(); return; }
    const row = e.target.closest('[data-row][data-id]');
    if (row && !e.target.closest('[data-no-row]')) openDetails(rows.find((x) => x.id === row.dataset.id));
  };
  q('#ent').onchange = show; q('#reload').onclick = show; q('#who').oninput = render;
  return { show };
}
