// General report (PDF) for the selected time frame:
//   cover page -> general statistics -> yearly breakdown (several years) -> members, donations, expenses,
//   activities lists -> closing page signed and stamped by the president and the treasurer.
// Returns an array of A4 page HTML strings, rendered to PDF by reports.js `renderPages`.
import { esc, loadSettings, fmtDate, LOGO_SVG } from '../ui.js';
import { pageHtml, section, infoTable, paragraph, signerFor, today, refCode, ensureFonts, PAGE_W, PAGE_H } from './reports.js';
import { code, expiryOf } from './store.js';
import { computeScope } from './scope.js';
import { yearsLabel } from './years.js';
import { METHODS } from './donations.js';

const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
// Free-text columns (details, notes) are wrapped, so they only need a sanity limit, not a one-line cut.
const TEXT_MAX = 400;
const byDate = (f) => (a, b) => (new Date(f(a)) - new Date(f(b))) || 0;

// ---------- cover ----------
function coverHtml({ s, years, ref }) {
  const L = PAGE_W > PAGE_H;   // landscape: tighter sizes so the content fits the shorter page
  const logo = s.logo ? `<img src="${esc(s.logo)}" crossorigin="anonymous" style="width:100%;height:100%;object-fit:contain" alt="">` : LOGO_SVG;
  const label = yearsLabel(years);
  const single = years.length === 1;
  const list = !single && years.length <= 8 && label.includes('–') ? `<div style="margin-top:${L ? 4 : 10}px;font-size:${L ? 14 : 15}px;font-weight:700;color:#475569;line-height:1.8">${years.join(' • ')}</div>` : '';
  return `<div style="width:${PAGE_W}px;height:${PAGE_H}px;background:#fff;direction:rtl;font-family:Cairo,sans-serif;color:#1E293B;position:relative;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column">
    <div style="height:16px;background:linear-gradient(90deg,#1D63B8 0%,#1EA83C 50%,#F37021 100%)"></div>
    <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 ${L ? 120 : 70}px">
      <div style="width:${L ? 140 : 210}px;height:${L ? 140 : 210}px;display:flex;align-items:center;justify-content:center">${logo}</div>
      <div style="margin-top:${L ? 12 : 22}px;font-size:34px;font-weight:900;color:#123D73;line-height:1.6">${esc(s.name)}</div>
      <div style="font-size:15px;font-weight:700;color:#1D63B8;letter-spacing:.6px;line-height:1.6">TASSIRA YOUTH ASSOCIATION FOR DEVELOPMENT</div>
      <div style="font-size:14px;color:#64748b;line-height:1.8">${esc(s.address || '')}</div>
      <div style="width:120px;height:5px;background:linear-gradient(90deg,#1D63B8,#1EA83C,#F37021);margin:${L ? '18px 0 16px' : '40px 0 34px'}"></div>
      <div style="width:100%;background:linear-gradient(135deg,#123D73 0%,#1D63B8 70%,#1EA83C 100%);color:#fff;padding:${L ? 14 : 26}px 10px"><span style="font-size:${L ? 38 : 50}px;font-weight:900;line-height:1.5">التقرير العام</span></div>
      <div style="margin-top:${L ? 16 : 34}px;width:100%;border:2px solid #1D63B8;background:#F4F8FD;padding:${L ? 12 : 20}px 16px">
        <div style="font-size:16px;font-weight:800;color:#475569;line-height:1.8">${single ? 'السنة المشمولة بالتقرير' : 'السنوات المشمولة بالتقرير'}</div>
        <div style="font-size:${L ? 40 : 54}px;font-weight:900;color:#123D73;line-height:1.5;direction:ltr">${esc(label)}</div>${list}
      </div>
      <div style="margin-top:${L ? 16 : 34}px;font-size:14px;color:#64748b;line-height:2">حرر بتاريخ: ${esc(today())}<br><span style="font-family:monospace;font-weight:700;color:#123D73;direction:ltr;display:inline-block">${esc(ref)}</span></div>
    </div>
    <div style="background:#123D73;color:#fff;text-align:center;padding:11px 44px;font-size:12px;line-height:1.6">${esc(s.name)} — معاً من أجل تنمية شاملة ومستدامة</div>
  </div>`;
}

// ---------- tables ----------

const tableHtml = (cols, rowsHtml) => `<table style="width:100%;border-collapse:collapse;font-size:12px;${cols.every((c) => c.w) ? 'table-layout:fixed;' : ''}"><thead><tr>${cols.map((c) => `<th style="background:#123D73;color:#fff;padding:7px 8px;text-align:right;font-weight:800;line-height:1.5;${c.w ? `width:${c.w};` : ''}">${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table>`;
// app.css sets `td { text-wrap: nowrap }` globally, and the PDF pages live in the same document, so every report
// cell opts back in to wrapping. `overflow-wrap:break-word` only breaks a word that cannot fit on its own line
// (dates, numbers and short words are never split), and it is safe for both fixed and auto table layouts.
const CELL = 'padding:6px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top;line-height:1.6;font-weight:600;white-space:normal;text-wrap:wrap;overflow-wrap:break-word;';
const rowHtml = (cols, r, i) => `<tr style="background:${i % 2 ? '#F1F5F9' : '#fff'}">${cols.map((c) => `<td style="${CELL}${c.ltr ? 'direction:ltr;text-align:right;' : ''}">${esc(c.v(r) ?? '')}</td>`).join('')}</tr>`;
const totalHtml = (cols, text) => `<tr><td colspan="${cols.length}" style="white-space:normal;text-wrap:wrap;padding:9px 10px;background:#E8F0FB;border-right:5px solid #1D63B8;font-weight:900;font-size:13px;color:#123D73;line-height:1.6">${esc(text)}</td></tr>`;

/** Height of the body area of a page that has this title (measured on a real, hidden page). */
function bodyLimit(s, title) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0';
  host.innerHTML = pageHtml({ s, title, ref: 'X', dateText: 'x', body: '', sign: null, pageNo: 1, pages: 1, footNote: '' });
  document.body.append(host);
  const h = host.querySelector('[data-body]').clientHeight;
  host.remove();
  return h - 10;   // small safety margin
}
const makeProbe = () => {
  const p = document.createElement('div');
  p.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W - 88}px;padding-top:6px;box-sizing:content-box;display:flow-root;direction:rtl;font-family:Cairo,sans-serif;color:#1E293B`;
  document.body.append(p);
  return p;
};

/** Flows independent blocks of HTML onto as few pages as possible. Returns an array of body strings. */
function flowBlocks(s, title, blocks) {
  const limit = bodyLimit(s, title), probe = makeProbe(), pages = [];
  try {
    for (const b of blocks) {
      probe.insertAdjacentHTML('beforeend', `<div>${b}</div>`);
      if (probe.offsetHeight > limit && probe.children.length > 1) {
        const last = probe.lastElementChild; last.remove();
        pages.push(probe.innerHTML); probe.innerHTML = ''; probe.append(last);
      }
    }
    if (probe.children.length) pages.push(probe.innerHTML);
  } finally { probe.remove(); }
  return pages;
}

/** A section that starts on its own page: summary on top, then a table that continues over as many pages as needed. */
function paginateTable(s, { title, intro, cols, rows, total, empty }) {
  const limit = bodyLimit(s, title), probe = makeProbe(), pages = [];
  const cont = `<div style="font-size:12px;font-weight:800;color:#64748b;margin:6px 0 8px">${esc(title)} — تابع</div>`;
  try {
    if (!rows.length) return [`${intro || ''}<p style="text-align:center;color:#94a3b8;font-weight:800;padding:40px 0;font-size:15px">${esc(empty || 'لا توجد بيانات خلال هذه الفترة')}</p>`];
    const start = (first) => { probe.innerHTML = (first ? intro || '' : cont) + tableHtml(cols, ''); const tb = probe.querySelectorAll('tbody'); return tb[tb.length - 1]; };
    let tbody = start(true), onPage = 0;
    rows.forEach((r, i) => {
      tbody.insertAdjacentHTML('beforeend', rowHtml(cols, r, onPage));
      if (probe.offsetHeight > limit && onPage > 0) {
        tbody.lastElementChild.remove(); pages.push(probe.innerHTML);
        tbody = start(false); onPage = 0;
        tbody.insertAdjacentHTML('beforeend', rowHtml(cols, r, onPage));
      }
      onPage++;
    });
    if (total) {
      tbody.insertAdjacentHTML('beforeend', totalHtml(cols, total));
      if (probe.offsetHeight > limit && onPage > 1) {   // keep the total together with at least the last row
        tbody.lastElementChild.remove();
        const lastRow = tbody.lastElementChild; lastRow.remove(); pages.push(probe.innerHTML);
        tbody = start(false); tbody.append(lastRow); tbody.insertAdjacentHTML('beforeend', totalHtml(cols, total));
      }
    }
    pages.push(probe.innerHTML);
  } finally { probe.remove(); }
  return pages;
}

// ---------- main ----------
export async function buildFullReport({ snap, years }) {
  const s = await loadSettings();
  const [president, treasurer] = await Promise.all([signerFor('الرئيس'), signerFor('أمين المال')]);
  await ensureFonts();

  const sc = computeScope(snap, years), d = sc.d;
  const label = yearsLabel(years);
  const ref = refCode('GEN', new Date().toISOString().slice(0, 10));
  const sections = [];   // { title, bodies[] }

  // 1) general statistics
  const paidPct = d.totalMembers ? Math.round((d.paidCount / d.totalMembers) * 100) : 0;
  const finMax = Math.max(d.totalIncome, d.totalExpenses, 1);
  const pdfBar = (lbl, val, col) => { const pct = Math.min(100, Math.round((val / finMax) * 100)); return `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:3px"><span>${esc(lbl)}</span><span>${num(val)} درهم (${pct}%)</span></div><div style="width:100%;height:12px;background:#e2e8f0;border-radius:6px;overflow:hidden"><div style="width:${pct}%;height:100%;background:${col}"></div></div></div>`; };
  const blocks = [
    `${section('الفترة المشمولة بالتقرير')}${infoTable([[years.length === 1 ? 'السنة' : 'السنوات', `<b style="direction:ltr;display:inline-block">${esc(label)}</b>`]])}
     ${section('إحصائيات المنخرطين')}${infoTable([
      ['إجمالي الإنخراطات المعتمدين في الفترة', String(d.totalMembers)],
      ['المنخرطون المؤدون', `${d.paidCount} (${paidPct}%)`],
      ['المنخرطون المنتهية عضويتهم (حالياً)', String(d.expiredCount)],
      ['المنخرطون في انتظار الأداء', String(d.unpaidCount)],
      ['طلبات الانخراط قيد الانتظار', String(d.pendingReqCount)]])}`,
    `${section('الملخص المالي')}${infoTable([
      ['مداخيل واجبات الانخراط', `${num(d.memberIncome)} درهم`],
      ['التبرعات المالية ', `${num(d.donationsIncome)} درهم`],
      ['مجموع المداخيل المالية', `<b>${num(d.totalIncome)} درهم</b>`],
      ['مجموع المصاريف', `<b style="color:#dc2626">${num(d.totalExpenses)} درهم</b>`],
      ['الرصيد الصافي التقديري', `<b style="color:${d.netBalance >= 0 ? '#1EA83C' : '#dc2626'}">${num(d.netBalance)} درهم</b>`]])}`,
    `${section('تمثيل بياني مختصر')}<div style="background:#f8fafc;border:1px solid #e2e8f0;padding:12px 16px;border-radius:8px">${pdfBar('مداخيل الانخراط', d.memberIncome, '#1D63B8')}${pdfBar('التبرعات المالية ', d.donationsIncome, '#1EA83C')}${pdfBar('المصاريف', d.totalExpenses, '#dc2626')}</div>`,
    `${section('التبرعات العينية والأنشطة والأفكار')}${infoTable([
      ['التبرعات العينية المؤكدة', String(d.confirmedInKindCount)],
      ['التبرعات قيد الانتظار', String(d.pendingDonCount)],
      ['عدد الأنشطة المسجلة', String(d.activitiesCount)],
      ['الأفكار الواردة (غير المقروءة)', `${d.ideasCount} (${d.unreadIdeas} غير مقروءة)`]])}`,
  ];

  // yearly breakdown when several years are selected
  if (years.length > 1) {
    const per = years.map((y) => ({ y, d: computeScope(snap, [y]).d }));
    const cols = [{ h: 'السنة', v: (r) => r.y }, { h: 'المنخرطون المؤدون', v: (r) => r.d.paidCount }, { h: 'مداخيل الانخراط', v: (r) => num(r.d.memberIncome) }, { h: 'التبرعات المالية', v: (r) => num(r.d.donationsIncome) }, { h: 'المصاريف', v: (r) => num(r.d.totalExpenses) }, { h: 'الرصيد (د.م)', v: (r) => num(r.d.netBalance) }];
    blocks.push(`${section('التفصيل السنوي (د.م)')}${tableHtml(cols, per.map((r, i) => rowHtml(cols, r, i)).join('') + totalHtml(cols, `المجموع: مداخيل ${num(d.totalIncome)} — مصاريف ${num(d.totalExpenses)} — رصيد ${num(d.netBalance)} د.م`))}`);
  }
  sections.push({ title: `التقرير العام — ${label}`, bodies: flowBlocks(s, `التقرير العام — ${label}`, blocks) });

  const periodRow = [years.length === 1 ? 'السنة' : 'السنوات', esc(label)];

  // 2) members
  const memberNum = (r) => {
    const raw = r.m?.member_no ?? code(r.m) ?? '';
    const match = String(raw).match(/(\d+)$/) || String(raw).match(/\d+/);
    return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
  };
  const mrows = [...sc.memberRows].sort((a, b) =>
    memberNum(a) - memberNum(b) || String(a.m?.full_name || '').localeCompare(String(b.m?.full_name || ''), 'ar'));

const stText = { paid: 'مؤدى', expired: 'منتهية', pending: 'غير مؤدى' };
  const stOf = (r) => (r.status === 'paid' && r.expiredNow ? 'مؤدى (منتهية حالياً)' : stText[r.status]);
  sections.push({ title: 'لائحة المنخرطين', bodies: paginateTable(s, {
    title: 'لائحة المنخرطين',
    intro: infoTable([periodRow, ['عدد المنخرطين', String(d.totalMembers)], ['مؤدون / منتهية حالياً / في انتظار الأداء', `${d.paidCount} / ${d.expiredCount} / ${d.unpaidCount}`]]) + '<div style="height:12px"></div>',
    cols: [
      { h: 'الرقم', v: (r) => code(r.m), ltr: true, w: '11%' }, { h: 'الاسم', v: (r) => r.m.full_name }, { h: 'البطاقة الوطنية', v: (r) => r.m.cin, ltr: true },
      { h: 'الهاتف', v: (r) => r.m.phone, ltr: true }, { h: 'الصفة', v: (r) => r.m.title }, { h: 'الحالة', v: (r) => stOf(r) },
      { h: 'تاريخ الأداء / الانتهاء', v: (r) => (r.status === 'paid' ? fmtDate(r.pay.paid_at) : r.status === 'expired' ? 'انتهت ' + fmtDate(expiryOf(r.m)) : '—') },
      { h: 'الواجب (د.م)', v: (r) => (r.status === 'paid' ? num(r.amount) : '—') }],
    rows: mrows, total: `مجموع واجبات الانخراط المؤداة في الفترة: ${num(d.memberIncome)} د.م`, empty: 'لا يوجد منخرطون خلال هذه الفترة' }) });

  // 3) donations
  const drows = [...sc.donations].sort(byDate((r) => r.donated_at));
  const stD = { pending: 'في الانتظار', confirmed: 'مؤكد', rejected: 'مرفوض' };
  sections.push({ title: 'سجل التبرعات', bodies: paginateTable(s, {
    title: 'سجل التبرعات',
    intro: infoTable([periodRow, ['عدد التبرعات المسجلة', String(drows.length)], ['التبرعات المالية ', `${num(d.donationsIncome)} درهم`], ['التبرعات العينية المؤكدة', String(d.confirmedInKindCount)], ['قيد الانتظار', String(d.pendingDonCount)]]) + '<div style="height:12px"></div>',
    cols: [
      { h: 'التاريخ', v: (r) => fmtDate(r.donated_at), w: '13%' },
      { h: 'المتبرع', v: (r) => r.donor_name || r.display_name || 'فاعل خير', w: '17%' },
      { h: 'النوع', v: (r) => (r.kind === 'in_kind' ? 'عيني' : 'مالي'), w: '8%' },
      { h: 'المبلغ / التبرع', v: (r) => (r.kind === 'in_kind' ? r.item : num(r.amount) + ' د.م'), w: '14%' },
      { h: 'الحالة', v: (r) => stD[r.status] || r.status, w: '10%' },
      { h: 'التفاصيل', v: (r) => cut(r.details, TEXT_MAX), w: '38%' }],
    rows: drows, total: `مجموع التبرعات المالية : ${num(d.donationsIncome)} د.م`, empty: 'لا توجد تبرعات خلال هذه الفترة' }) });

  // 4) expenses
  const erows = [...sc.expenses].sort(byDate((r) => r.spent_at));
  sections.push({ title: 'سجل المصاريف', bodies: paginateTable(s, {
    title: 'سجل المصاريف',
    intro: infoTable([periodRow, ['عدد عمليات الصرف', String(erows.length)], ['مجموع المصاريف', `${num(d.totalExpenses)} درهم`]]) + '<div style="height:12px"></div>',
    cols: [
      { h: 'التاريخ', v: (r) => fmtDate(r.spent_at), w: '14%' }, { h: 'المبلغ (د.م)', v: (r) => num(r.amount), w: '12%' }, { h: 'صُرف في', v: (r) => r.purpose, w: '22%' },
      { h: 'المنفذ', v: (r) => r.spent_by || '—', w: '14%' }, { h: 'التفاصيل', v: (r) => cut(r.details, TEXT_MAX), w: '38%' }],
    rows: erows, total: `مجموع المصاريف: ${num(d.totalExpenses)} د.م`, empty: 'لا توجد مصاريف خلال هذه الفترة' }) });

  // 5) activities
  const arows = [...sc.activities].sort(byDate((a) => a.activity_date || a.created_at));
  sections.push({ title: 'سجل الأنشطة', bodies: paginateTable(s, {
    title: 'سجل الأنشطة',
    intro: infoTable([periodRow, ['عدد الأنشطة المنجزة', String(arows.length)]]) + '<div style="height:12px"></div>',
    cols: [
      { h: 'التاريخ', v: (a) => fmtDate(a.activity_date || a.created_at), w: '15%' }, { h: 'النشاط', v: (a) => a.title, w: '25%' }, { h: 'المكان', v: (a) => a.location || '—', w: '17%' },
      { h: 'نبذة', v: (a) => cut(a.description || a.details, TEXT_MAX), w: '43%' }],
    rows: arows, total: `عدد الأنشطة: ${arows.length}`, empty: 'لا توجد أنشطة خلال هذه الفترة' }) });

  // 6) closing page: both signatures + stamp
  const closing = `${infoTable([periodRow, ['مجموع المداخيل المالية', `${num(d.totalIncome)} درهم`], ['مجموع المصاريف', `${num(d.totalExpenses)} درهم`], ['الرصيد الصافي التقديري', `<b style="color:${d.netBalance >= 0 ? '#1EA83C' : '#dc2626'}">${num(d.netBalance)} درهم</b>`]])}
    <div style="margin-top:22px">${paragraph(`نحن الموقعين أسفله، رئيس وأمين مال ${esc(s.name)}، نصادق على صحة المعطيات الواردة في هذا التقرير العام والخاصة بالفترة <b>${esc(label)}</b>، والمستخرجة من سجلات الجمعية بتاريخ ${esc(today())}.`)}</div>`;

  // assemble
  const flat = sections.flatMap((x) => x.bodies.map((body) => ({ title: x.title, body })));
  const total = 1 + flat.length + 1;
  const dateText = 'حرر بتاريخ: ' + today();
  const pages = [coverHtml({ s, years, ref })];
  flat.forEach((p, i) => pages.push(pageHtml({ s, title: p.title, ref, dateText, body: p.body, sign: null, pageNo: i + 2, pages: total, footNote: '' })));
  pages.push(pageHtml({ s, title: 'المصادقة والاعتماد', ref, dateText, body: closing, pageNo: total, pages: total, footNote: `حرر في ${today()}`,
    signs: [{ sign: president, signature: s.president_signature }, { sign: treasurer, signature: s.signature }] }));
  return pages;
}
