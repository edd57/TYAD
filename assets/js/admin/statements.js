// Generates + stores the official Arabic PDFs: donation statement, expense report, activity report.
// Each is generated when the record is saved/confirmed and only displayed afterwards (like member cards).
import { sb } from '../supabase.js';
import { esc, toast, loadSettings, fmtDate, downloadUrl, shareImage, prefetchFile } from '../ui.js';
import { modal } from './modal.js';
import { saveToArchive } from './archive-save.js';
import { section, infoTable, paragraph, pageHtml, signerFor, amountWords, refCode, buildAndStore, today, PAGE_W } from './reports.js';
export function openDocViewer({ title, imgUrl, pdfUrl, name, waText, phone, onRegen, archive }) {
  const { el, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${title}</h3>
    <div class="bg-slate-100 rounded-xl p-3"><img src="${esc(imgUrl)}" alt="" class="block mx-auto w-full max-w-sm border border-slate-200 bg-white"></div>
    <p class="text-[11px] text-slate-500 text-center mt-2">وثيقة A4 بصيغة PDF — الصورة أعلاه معاينة للصفحة الأولى</p>
    <div class="grid grid-cols-2 gap-2 mt-4">
      <button data-wa class="btn bg-tyadGreen text-white"><i class="fa-brands fa-whatsapp"></i> ${phone ? 'واتساب' : 'واتساب'}</button>
      <button data-dl class="btn btn-pdf"><i class="fa-solid fa-file-pdf"></i> تحميل PDF</button>
      <button data-save class="col-span-2 btn btn-secondary"><i class="fa-solid fa-box-archive"></i> حفظ في الأرشيف</button>
      <a data-png class="col-span-2 text-center text-xs text-tyadBlue underline cursor-pointer">تحميل معاينة الصفحة الأولى (PNG)</a>
    </div>
    <button data-regen class="block mx-auto mt-3 text-xs text-slate-400 underline">إعادة إنشاء الوثيقة (بعد تغيير الشعار أو الختم مثلاً)</button>`, 'max-w-md');
  prefetchFile(pdfUrl);
  el.querySelector('[data-dl]').onclick = () => downloadUrl(pdfUrl, name + '.pdf');
  el.querySelector('[data-png]').onclick = () => downloadUrl(imgUrl, name + '.png');
  el.querySelector('[data-wa]').onclick = () => shareImage(pdfUrl, name + '.pdf', waText, phone);
  el.querySelector('[data-save]').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; await saveToArchive(pdfUrl, archive); b.disabled = false; };
  el.querySelector('[data-regen]').onclick = () => { close(); onRegen?.(); };
  return { el, close };
}
import { METHODS } from './donations.js';

const nl = (t) => esc(t).replace(/\n/g, '<br>');
const money = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const isImg = (u) => /\.(png|jpe?g|webp|gif)($|\?)/i.test(u || '');
const place = (s) => (s.address || 'دوار تسيرة').split('،')[0].trim() || 'دوار تسيرة';
const amountBox = (label, big, words, color = '#1EA83C') => `<div style="margin:18px 0 6px;border:2px solid ${color};background:#F6FBF7;padding:14px 18px;text-align:center"><div style="font-size:13px;font-weight:700;color:#475569;line-height:1.7">${esc(label)}</div><div style="font-size:34px;font-weight:900;color:${color};line-height:1.5">${big}</div>${words ? `<div style="font-size:14px;font-weight:700;color:#123D73;line-height:1.8">( ${esc(words)} )</div>` : ''}</div>`;
const generic = (fn) => { const m = new Map(); return (id) => { if (!m.has(id)) m.set(id, fn(id).finally(() => m.delete(id))); return m.get(id); }; };

// ================= donations =================
export const generateDonationStatement = generic(async (id) => {
  const { data: r, error } = await sb.from('donations').select('*').eq('id', id).single(); if (error) throw error;
  const s = await loadSettings(), sign = await signerFor('أمين المال');
  const who = r.donor_name || r.display_name || 'فاعل خير', ref = refCode('DON', r.id), inKind = r.kind === 'in_kind', when = fmtDate(r.donated_at);
  const text = inKind
    ? `تشهد ${esc(s.name)} بأنها توصلت من السيد(ة) <b>${esc(who)}</b> بتبرع عيني يتمثل في: <b>${esc(r.item)}</b>، وذلك بتاريخ <b>${esc(fmtDate(r.donated_at))}</b>، لفائدة أنشطة الجمعية ومشاريعها.`
    : `تشهد ${esc(s.name)} بأنها توصلت من السيد(ة) <b>${esc(who)}</b> بمبلغ قدره <b>${money(r.amount)} درهم</b> (${esc(amountWords(r.amount))})، وذلك بتاريخ <b>${esc(fmtDate(r.donated_at))}</b>، على سبيل التبرع لفائدة أنشطة الجمعية ومشاريعها.`;
  const body = `<div style="margin-top:22px">${paragraph(text)}${paragraph('وتتقدم الجمعية بجزيل الشكر والامتنان لصاحب(ة) هذه المبادرة الكريمة، وتعد بتوظيف هذا الدعم في خدمة التنمية المحلية بدوار تسيرة وفق قوانينها الأساسية وبكل شفافية.')}</div>
    ${inKind ? amountBox('التبرع العيني', esc(r.item), '', '#4F46E5') : amountBox('المبلغ المتوصل به', money(r.amount) + ' درهم', amountWords(r.amount))}
    ${section('تفاصيل التبرع')}
    ${infoTable([['رقم المرجع', `<span dir="ltr" style="font-family:monospace">${ref}</span>`], ['اسم المتبرع', esc(who)], ['نوع التبرع', inKind ? 'تبرع عيني' : 'تبرع مالي'],
      inKind ? ['وصف التبرع', esc(r.item)] : ['المبلغ', `${money(r.amount)} درهم`], inKind ? null : ['المبلغ بالحروف', esc(amountWords(r.amount))],
      ['طريقة / مصدر التبرع', esc(METHODS[r.method] || r.method || '—')], r.details ? ['التفاصيل', nl(r.details)] : null, ['تاريخ ووقت التبرع', esc(when)]])}
    <p style="margin-top:20px;font-size:12px;color:#64748b;line-height:1.9">سلمت هذه الوثيقة للمعني بالأمر للإدلاء بها عند الاقتضاء.</p>`;
  const page = pageHtml({ s, title: 'بيان تبرع', ref, dateText: 'حرر بتاريخ: ' + today(), body, sign, pageNo: 1, pages: 1, footNote: `حرر بـ${place(s)} في ${today()}` });
  const { pdfUrl, imgUrl } = await buildAndStore(`docs/donations/${id}/statement`, [page]);
  const { data: row, error: e2 } = await sb.from('donations').update({ statement_url: pdfUrl, statement_img_url: imgUrl }).eq('id', id).select().single();
  if (e2) throw e2; return row;
});

export async function showDonationStatement(r, after) {
  if (r.status !== 'confirmed') return toast('يُصدر البيان للتبرعات المؤكدة فقط', 'err');
  try {
    let row = r;
    if (!row.statement_url || !row.statement_img_url) { toast('جارٍ إنشاء البيان...'); row = await generateDonationStatement(r.id); after?.(); }
    const open = (x) => openDocViewer({ title: '<i class="fa-solid fa-file-lines"></i> بيان التبرع', imgUrl: x.statement_img_url, pdfUrl: x.statement_url, name: 'بيان-تبرع-' + refCode('DON', x.id),
      waText: `السلام عليكم ${x.donor_name || ''}، هذا بيان تبرعكم لفائدة ${'جمعية شباب تسيرة للتنمية'}. شكراً لكم 🌿`, phone: x.donor_phone,
      archive: { category: 'donations', title: `بيان تبرع ${refCode('DON', x.id)} — ${x.donor_name || x.display_name || 'فاعل خير'}`, sourceKey: 'donation:' + x.id, date: x.donated_at },
      onRegen: async () => { try { toast('جارٍ إعادة الإنشاء...'); const n = await generateDonationStatement(x.id); after?.(); open(n); } catch (e) { toast(e.message, 'err'); } } });
    open(row);
  } catch (e) { console.error(e); toast('تعذر إنشاء البيان: ' + (e.message || e), 'err'); }
}
export async function regenDonationStatement(id) {   // after save/confirm — never throws
  toast('جارٍ إنشاء بيان التبرع...');
  try { await generateDonationStatement(id); toast('تم إنشاء بيان التبرع'); return true; } catch (e) { console.error(e); toast('تعذر إنشاء البيان: ' + (e.message || e), 'err'); return false; }
}

// ================= expenses =================
export const generateExpenseReport = generic(async (id) => {
    const { data: r, error } = await sb.from('expenses').select('*').eq('id', id).single(); if (error) throw error;
    const s = await loadSettings(), sign = await signerFor('أمين المال');
    const ref = refCode('EXP', r.id), img = isImg(r.receipt_url);
    const exec = r.spent_by ? `<b>${esc(r.spent_by)}</b>` : '';
    const text = `تم صرف مبلغ قدره <b>${money(r.amount)} درهم</b> (${esc(amountWords(r.amount))}) من ميزانية ${esc(s.name)}، بتاريخ <b>${esc(fmtDate(r.spent_at))}</b>، من أجل: <b>${esc(r.purpose)}</b>${exec ? `، وقد تولى تنفيذ هذه العملية السيد(ة) ${exec}` : ''}.`;
    const body = `<div style="margin-top:22px">${paragraph(text)}</div>
      ${amountBox('المبلغ المصروف', money(r.amount) + ' درهم', amountWords(r.amount), '#F37021')}
      ${section('تفاصيل المصروف')}
      ${infoTable([['رقم المرجع', `<span dir="ltr" style="font-family:monospace">${ref}</span>`], ['تاريخ ووقت الصرف', esc(fmtDate(r.spent_at))], ['ما صُرف عليه', esc(r.purpose)], ['المبلغ', `${money(r.amount)} درهم`],
        ['المبلغ بالحروف', esc(amountWords(r.amount))], ['منفذ العملية', r.spent_by ? esc(r.spent_by) : ''], r.details ? ['التفاصيل', nl(r.details)] : null,
        ['وثيقة الإثبات', r.receipt_url ? (img ? 'مرفقة في الصفحة الموالية' : 'ملف PDF محفوظ لدى الجمعية') : 'غير مرفقة']])}
      <div style="display:flex;gap:18px;margin-top:26px"><div style="flex:1;border:1px dashed #94a3b8;padding:10px 14px;min-height:96px;text-align:center"><div style="font-size:13px;font-weight:800;color:#123D73;line-height:1.7">منفذ العملية</div><div style="font-size:12px;color:#64748b;line-height:1.7">${esc(r.spent_by || '')}</div><div style="font-size:11px;color:#94a3b8;margin-top:8px">الاسم والتوقيع</div></div></div>`;
    const pages = [{ body, sign }];
    if (img) pages.push({ body: `<div style="margin-top:22px;text-align:center"><div style="border:1px solid #e2e8f0;padding:10px;height:760px;display:flex;align-items:center;justify-content:center;background:#F8FAFC"><img src="${esc(r.receipt_url)}" crossorigin="anonymous" style="max-width:100%;max-height:100%;object-fit:contain" alt=""></div><p style="font-size:12px;color:#64748b;line-height:1.9;margin-top:8px">وثيقة الإثبات المرفقة بالمصروف رقم ${ref}</p></div>`, title: 'ملحق: وثيقة إثبات الأداء' });
    const html = pages.map((p, i) => pageHtml({ s, title: p.title || 'تقرير صرف', ref, dateText: 'حرر بتاريخ: ' + today(), body: p.body, sign: p.sign, pageNo: i + 1, pages: pages.length, footNote: `حرر بـ${place(s)} في ${today()}` }));
    const { pdfUrl, imgUrl } = await buildAndStore(`docs/expenses/${id}/report`, html);
    const { data: row, error: e2 } = await sb.from('expenses').update({ report_url: pdfUrl, report_img_url: imgUrl }).eq('id', id).select().single();
    if (e2) throw e2; return row;
});
export async function showExpenseReport(r, after) {
  try {
    let row = r;
    if (!row.report_url || !row.report_img_url) { toast('جارٍ إنشاء التقرير...'); row = await generateExpenseReport(r.id); after?.(); }
    const open = (x) => openDocViewer({ title: '<i class="fa-solid fa-file-invoice"></i> تقرير المصروف', imgUrl: x.report_img_url, pdfUrl: x.report_url, name: 'تقرير-مصروف-' + refCode('EXP', x.id),
      waText: `تقرير مصروف: ${x.purpose} — ${money(x.amount)} د.م`, phone: null,
      archive: { category: 'expenses', title: `تقرير مصروف — ${x.purpose}`, sourceKey: 'expense:' + x.id, date: x.spent_at },
      onRegen: async () => { try { toast('جارٍ إعادة الإنشاء...'); const n = await generateExpenseReport(x.id); after?.(); open(n); } catch (e) { toast(e.message, 'err'); } } });
    open(row);
  } catch (e) { console.error(e); toast('تعذر إنشاء التقرير: ' + (e.message || e), 'err'); }
}
export async function regenExpenseReport(id) {
  toast('جارٍ إنشاء تقرير المصروف...');
  try { await generateExpenseReport(id); toast('تم إنشاء تقرير المصروف'); return true; } catch (e) { console.error(e); toast('تعذر إنشاء التقرير: ' + (e.message || e), 'err'); return false; }
}

// ================= activities =================
function paginate(text, first, rest) {   // split long text on paragraph / word boundaries into page-sized chunks
  const out = []; let budget = first, cur = '';
  const push = () => { out.push(cur.trim()); cur = ''; budget = rest; };
  for (const para of String(text || '').split(/\n+/)) {
    for (const w of para.split(' ')) { if ((cur + w).length > budget) push(); cur += w + ' '; }
    cur += '\n';
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}
export const generateActivityReport = generic(async (id) => {
  const { data: a, error } = await sb.from('activities').select('*').eq('id', id).single(); if (error) throw error;
  const s = await loadSettings(), sign = await signerFor('الرئيس');
  const ref = refCode('ACT', a.id), photos = (a.photos?.length ? a.photos : a.photo_url ? [a.photo_url] : []).slice(0, 12);
  const chunks = paginate(a.details || '', 700, 2000);
  const pages = [];
  pages.push(`<div style="margin-top:20px;text-align:center;font-size:20px;font-weight:900;color:#123D73;line-height:1.7">${esc(a.title)}</div>
    <div style="margin-top:10px">${infoTable([['رقم المرجع', `<span dir="ltr" style="font-family:monospace">${ref}</span>`], ['تاريخ النشاط', esc(a.activity_date ? fmtDate(a.activity_date) : fmtDate(a.created_at))], ['مكان النشاط', a.location ? esc(a.location) : ''], ['عدد الصور المرفقة', photos.length ? String(photos.length) : '']])}</div>
    ${a.description ? section('نبذة عن النشاط') + paragraph(nl(a.description)) : ''}
    ${chunks[0] ? section('تفاصيل النشاط') + paragraph(nl(chunks[0])) : ''}`);
  chunks.slice(1).forEach((c) => pages.push(`<div style="margin-top:18px">${section('تفاصيل النشاط (تابع)')}${paragraph(nl(c))}</div>`));
  for (let i = 0; i < photos.length; i += 4) {
    const grp = photos.slice(i, i + 4);
    pages.push(`<div style="margin-top:12px">${section('صور النشاط')}<div style="display:flex;flex-wrap:wrap;gap:12px">${grp.map((u) => `<div style="width:${(PAGE_W - 88 - 12) / 2}px;height:300px;border:1px solid #e2e8f0;background:#F8FAFC;display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="${esc(u)}" crossorigin="anonymous" style="width:100%;height:100%;object-fit:cover" alt=""></div>`).join('')}</div></div>`);
  }
  const html = pages.map((b, i) => pageHtml({ s, title: 'تقرير نشاط', ref, dateText: 'حرر بتاريخ: ' + today(), body: b, sign: i === pages.length - 1 ? sign : null, pageNo: i + 1, pages: pages.length, footNote: `حرر بـ${place(s)} في ${today()}` }));
  const { pdfUrl, imgUrl } = await buildAndStore(`docs/activities/${id}/report`, html);
  const { data: row, error: e2 } = await sb.from('activities').update({ report_url: pdfUrl, report_img_url: imgUrl }).eq('id', id).select().single();
  if (e2) throw e2; return row;
});
export async function showActivityReport(a, after) {
  try {
    let row = a;
    if (!row.report_url || !row.report_img_url) { toast('جارٍ إنشاء التقرير...'); row = await generateActivityReport(a.id); after?.(); }
    const open = (x) => openDocViewer({ title: '<i class="fa-solid fa-file-lines"></i> تقرير النشاط', imgUrl: x.report_img_url, pdfUrl: x.report_url, name: 'تقرير-نشاط-' + refCode('ACT', x.id),
      waText: `تقرير نشاط: ${x.title}`, phone: null,
      archive: { category: 'activities', title: `تقرير نشاط — ${x.title}`, sourceKey: 'activity:' + x.id, date: x.activity_date || x.created_at },
      onRegen: async () => { try { toast('جارٍ إعادة الإنشاء...'); const n = await generateActivityReport(x.id); after?.(); open(n); } catch (e) { toast(e.message, 'err'); } } });
    open(row);
  } catch (e) { console.error(e); toast('تعذر إنشاء التقرير: ' + (e.message || e), 'err'); }
}
export async function regenActivityReport(id) {
  toast('جارٍ إنشاء تقرير النشاط...');
  try { await generateActivityReport(id); toast('تم إنشاء تقرير النشاط'); return true; } catch (e) { console.error(e); toast('تعذر إنشاء التقرير: ' + (e.message || e), 'err'); return false; }
}