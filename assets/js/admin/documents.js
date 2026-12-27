import { expiryOf } from './store.js';
// Member card + invoice: generated ONCE (when a member is marked paid or their data changes),
// stored in Supabase Storage (docs/<member>/...), and only displayed afterwards.
import { sb } from '../supabase.js';
import { esc, loadScript, loadSettings, applyBrand, toast, fmtDate, downloadUrl, shareImage, shareFileNative } from '../ui.js';
import { modal } from './modal.js';
import { saveToArchive } from './archive-save.js';
import { code, treasurerName, loadBoard, store } from './store.js';

const H2C = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const QRJS = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
// Each card is laid out at 428x270 px = 85.6x54 mm (standard CR80 card) at 5 px/mm.
// Scale 300/25.4/5 -> 1011x638 px per side = exactly 300 DPI at real card size.
const CARD_SCALE = 300 / 25.4 / 5;

async function qrImg(text, size) {   // plain data-URL <img>, so the capture always includes it
  await loadScript(QRJS);
  // ASCII only: the library mis-sizes the QR for Arabic text ("code length overflow") because it adds hidden UTF-8 marker bytes.
  const ascii = String(text).replace(/[^\x20-\x7E]/g, '');
  const box = document.createElement('div'); new window.QRCode(box, { text: ascii, width: size, height: size, colorDark: '#123D73', correctLevel: window.QRCode.CorrectLevel.M });
  return `<img src="${box.querySelector('canvas').toDataURL('image/png')}" width="${size}" height="${size}" alt="QR">`;
}

function cardSheetHtml(m, qrHtml) {
  const d = fmtDate(m.paid_at || new Date());
  const y = String(m.paid_at || new Date().toISOString()).slice(0, 4);
  return `<div id="cardSheet" class="bg-white" style="width:428px">
    <div class="card-pvc flex flex-col justify-between">
      <div class="tyad-gradient px-4 py-2.5 flex items-center justify-between text-white"><div class="flex items-center gap-2.5"><div data-logo class="w-11 h-11 bg-white p-1 flex items-center justify-center"></div><div><h4 data-assoc-name class="font-black text-sm leading-snug"></h4><p class="text-[10px] text-blue-100 font-bold leading-snug">TASSIRA YOUTH ASSOCIATION FOR DEVELOPMENT</p></div></div><span class="bg-tyadOrange text-[10px] font-black px-2.5 py-1.5 leading-none">بطاقة منخرط</span></div>
      <div class="tyad-bar h-1 w-full"></div>
      <div class="flex items-center gap-4 px-4 py-3 flex-1 bg-gradient-to-l from-white via-white to-blue-50/50">
        <div class="w-24 h-28 border-2 border-tyadBlue bg-slate-100 overflow-hidden flex items-center justify-center text-3xl font-black text-tyadBlue shrink-0">${m.photo_url ? `<img src="${esc(m.photo_url)}" crossorigin="anonymous" class="w-full h-full object-cover" alt="">` : esc(m.full_name[0])}</div>
        <div class="space-y-2 flex-1 min-w-0"><div><span class="text-[10px] text-slate-400 block leading-snug">الاسم الكامل</span><p class="font-black text-tyadDark text-base leading-snug break-words">${esc(m.full_name)}</p></div>
          <div class="grid grid-cols-2 gap-2"><div><span class="text-[10px] text-slate-400 block leading-snug">البطاقة الوطنية</span><p class="font-mono font-bold text-xs leading-snug">${esc(m.cin)}</p></div><div><span class="text-[10px] text-slate-400 block leading-snug">الصفة</span><span class="inline-block bg-green-100 text-tyadGreen text-[10px] font-extrabold px-2 py-1 leading-none">${esc(m.board_position || m.title)}</span></div></div>
          <div class="grid grid-cols-2 gap-2"><div><span class="text-[10px] text-slate-400 block leading-snug">رقم الانخراط</span><p class="font-mono font-extrabold text-xs text-tyadBlue leading-snug">${code(m)}</p></div><div><span class="text-[10px] text-slate-400 block leading-snug">سنة الانخراط</span><p class="font-bold text-xs leading-snug">${y}</p></div></div></div></div>
      <div class="bg-tyadDark text-white px-4 py-2 flex justify-between text-[10px] leading-snug"><span data-assoc-address></span><b class="text-tyadOrange">TYAD</b></div></div>
    <div class="card-pvc flex flex-col justify-between"><div class="tyad-bar h-2 w-full"></div>
      <div class="p-4 flex-1 flex flex-col justify-between"><div class="flex items-start justify-between gap-3"><div class="space-y-1.5 text-[11px] text-slate-600 flex-1"><p class="font-extrabold text-tyadDark text-xs leading-snug">ملاحظة هامة:</p><p class="leading-relaxed">هذه البطاقة شخصية ولا يجوز تفويتها للغير. تثبت عضوية حاملها في <b data-assoc-name></b>.</p><p class="text-[10px] text-slate-500 leading-relaxed">في حالة ضياعها يرجى إعادتها إلى مقر الجمعية.</p></div>
        <div class="text-center shrink-0"><div class="p-1.5 bg-white border border-slate-200">${qrHtml}</div><span class="text-[9px] text-slate-400 block mt-0.5 leading-snug">امسح للتحقق</span></div></div>
        <div class="flex items-end justify-between border-t border-slate-100 pt-2"><div class="text-[10px] text-slate-500 leading-relaxed"><p>تاريخ الإصدار: <b>${d}</b></p><p>صالحة إلى غاية: <b>${fmtDate(expiryOf(m))}</b></p></div>
          <div class="text-center min-w-[120px]"><p class="text-[10px] font-extrabold text-tyadDark leading-snug">ختم وتوقيع الجمعية</p><div class="relative h-14 flex items-center justify-center"><img class="stampImg hidden absolute h-16 opacity-85" crossorigin="anonymous" alt=""><img class="sigImg hidden relative z-10 max-h-12" crossorigin="anonymous" alt=""></div></div></div></div>
      <div class="bg-slate-100 px-4 py-2 text-center text-[10px] font-bold text-tyadDark leading-snug">جمعية شباب تسيرة للتنمية — معاً من أجل تنمية شاملة ومستدامة</div></div></div>`;
}

function invoiceHtml(m, qrHtml) {   // 840x594 px = A5 landscape ratio
  const when = fmtDate(m.paid_at || new Date());
  return `<div id="invoiceEl" class="bg-white relative overflow-hidden flex flex-col" style="width:840px;height:594px;border:4px double #1D63B8;box-sizing:border-box">
    <div class="tyad-bar h-3 w-full"></div>
    <div class="flex items-center justify-between px-10 pt-5 pb-4 border-b-2 border-slate-100">
      <div class="flex items-center gap-4"><div data-logo class="flex items-center justify-center" style="width:72px;height:72px"></div><div><h2 data-assoc-name class="font-black text-tyadDark text-2xl leading-snug"></h2><p data-assoc-address class="text-sm text-slate-500 leading-snug"></p></div></div>
      <div class="text-left"><span class="inline-block bg-blue-50 text-tyadBlue border border-blue-200 font-black text-base px-4 py-1.5 leading-snug">وصل انخراط سنوي</span><p class="text-sm font-mono text-slate-500 mt-1">N° ${code(m)}</p></div></div>
    <div class="flex-1 flex items-center justify-between gap-8 px-10 py-4 text-lg leading-loose">
      <div class="space-y-2 flex-1"><p>يشهد أمين مال الجمعية أنه توصل من السيد(ة): <b class="text-tyadDark text-xl">${esc(m.full_name)}</b></p>
        <p>الحامل(ة) للبطاقة الوطنية رقم: <b class="font-mono text-tyadBlue">${esc(m.cin)}</b> &nbsp;|&nbsp; الصفة: <b>${esc(m.board_position || m.title)}</b></p>
        <p>بمبلغ قدره: <b class="text-tyadGreen text-xl">${Number(m.fee)} درهم</b></p><p>عن واجب الانخراط السنوي بتاريخ: <b>${when}</b></p></div>
      <div class="text-center shrink-0"><div class="p-2 border border-slate-200 bg-white">${qrHtml}</div><span class="text-xs text-slate-400">رمز التحقق</span></div></div>
    <div class="flex items-end justify-between px-10 pb-5 pt-3 border-t-2 border-slate-100"><p class="text-sm text-slate-500">حرر بدوار تسيرة في: <b>${when}</b></p>
      <div class="text-center" style="min-width:220px"><p class="text-sm font-extrabold text-tyadDark leading-snug">توقيع وطبع أمين المال</p><p class="text-xs text-slate-500 leading-snug">${esc(treasurerName())}</p>
        <div class="relative h-20 flex items-center justify-center"><img class="stampImg hidden absolute h-24 opacity-85" crossorigin="anonymous" alt=""><img class="sigImg hidden relative z-10 max-h-16" crossorigin="anonymous" alt=""></div></div></div></div>`;
}

// ---------- rendering helpers ----------
// wait only for images that actually have a src (empty stamp/signature <img> never fire load/error -> used to hang forever), and never wait more than 8 s for any one image
const imagesReady = (root) => Promise.all([...root.querySelectorAll('img')].filter((i) => i.getAttribute('src')).map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 8000); }))));
const nextFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
async function snap(el, scale) {
  await loadScript(H2C);
  return window.html2canvas(el, { scale, useCORS: true, backgroundColor: '#ffffff', logging: false });
}
const toBlob = (c, type = 'image/png') => new Promise((r) => c.toBlob(r, type));
async function putDoc(path, blob, type) {
  const { error } = await sb.storage.from('uploads').upload(path, blob, { contentType: type, upsert: true, cacheControl: '60' });
  if (error) throw error;
  return sb.storage.from('uploads').getPublicUrl(path).data.publicUrl + '?v=' + Date.now();   // ?v= defeats stale browser caches
}

async function doGenerate(id) {
  const { data: m, error } = await sb.from('members').select('*').eq('id', id).single();
  if (error) throw error;
  if (!m.paid) return m;
  const s = await loadSettings(); await loadBoard();
  const [qrCard, qrInv] = await Promise.all([qrImg(`${code(m)}|${m.cin || ''}`, 64), qrImg(`${code(m)}|${m.cin || ''}|${m.fee}DH`, 96)]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;direction:rtl';
  host.innerHTML = cardSheetHtml(m, qrCard) + invoiceHtml(m, qrInv);
  document.body.append(host);
  try {
    applyBrand(s);
    host.querySelectorAll('.stampImg').forEach((i) => { i.classList.toggle('hidden', !s.stamp); if (s.stamp) i.src = s.stamp; });
    host.querySelectorAll('.sigImg').forEach((i) => { i.classList.toggle('hidden', !s.signature); if (s.signature) i.src = s.signature; });
    await nextFrames();
    await Promise.all(['400', '600', '700', '800', '900'].map((w) => document.fonts.load(`${w} 16px Cairo`)));
    await document.fonts.ready; await imagesReady(host);
    const cardCanvas = await snap(host.querySelector('#cardSheet'), CARD_SCALE);
    const invCanvas = await snap(host.querySelector('#invoiceEl'), 2);
    await loadScript(JSPDF);
    const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
    pdf.addImage(invCanvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 148);
    const base = `docs/${id}`;
    const [card_url, invoice_img_url, invoice_pdf_url] = await Promise.all([
      putDoc(`${base}/card.png`, await toBlob(cardCanvas), 'image/png'),
      putDoc(`${base}/invoice.png`, await toBlob(invCanvas), 'image/png'),
      putDoc(`${base}/invoice.pdf`, pdf.output('blob'), 'application/pdf')]);
    const { data: row, error: e2 } = await sb.from('members').update({ card_url, invoice_img_url, invoice_pdf_url }).eq('id', id).select().single();
    if (e2) throw e2;
    const i = store.members.findIndex((x) => x.id === id); if (i >= 0) store.members[i] = row;
    return row;
  } finally { host.remove(); }
}
const inflight = new Map();
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('انتهت مهلة إنشاء الوثائق، حاول مرة أخرى')), ms))]);
export const generateDocs = (id) => { if (!inflight.has(id)) inflight.set(id, withTimeout(doGenerate(id), 60000).finally(() => inflight.delete(id))); return inflight.get(id); };

/** Call after a member is marked paid or edited. Never throws; shows progress/errors as toasts. */
export async function regenerate(id) {
  toast('جارٍ إنشاء البطاقة والوصل...');
  try { await generateDocs(id); toast('تم إنشاء البطاقة والوصل'); return true; }
  catch (e) { console.error(e); toast('تعذر إنشاء الوثائق: ' + (e.message || e), 'err'); return false; }
}

// ---------- viewing (no generation unless a paid member has no stored files yet) ----------
async function ensured(m) {
  if (m.card_url && m.invoice_img_url && m.invoice_pdf_url) return m;
  toast('جارٍ إنشاء الوثائق لأول مرة...');
  return generateDocs(m.id);
}
const viewer = (title, imgUrl, note, buttons) => modal(`<h3 class="font-black text-tyadDark mb-3">${title}</h3>
  <div class="bg-slate-100 rounded-xl p-3"><img src="${esc(imgUrl)}" alt="" class="block mx-auto w-full max-w-sm border border-slate-200 bg-white"></div>
  <p class="text-[11px] text-slate-500 text-center mt-2">${note}</p><div class="grid grid-cols-2 gap-2 mt-4">${buttons}</div>
  <button data-save class="btn btn-secondary w-full mt-2"><i class="fa-solid fa-box-archive"></i> حفظ في الأرشيف</button>
  <button data-regen class="block mx-auto mt-3 text-xs text-slate-400 underline">إعادة إنشاء الوثيقة (بعد تغيير الشعار أو الختم مثلاً)</button>`, 'max-w-md');

export async function showCard(m) {
  if (!m.paid) return toast('تُصدر البطاقة بعد تسجيل أداء الواجب', 'err');
  try {
    const row = await ensured(m), name = `بطاقة-${code(row)}`;
    const { el, close } = viewer('<i class="fa-solid fa-id-card"></i> بطاقة المنخرط (وجه فوق ظهر)', row.card_url,
      'الحجم الفعلي 85.6 × 54 مم لكل وجه • 1011 × 638 بكسل (300 DPI)',
      `<button data-wa class="btn bg-tyadGreen text-white"><i class="fa-brands fa-whatsapp"></i> ${m.phone ? 'واتساب' : 'واتساب'}</button><button data-dl class="btn bg-tyadBlue text-white"><i class="fa-solid fa-download"></i> تحميل</button>`);
    el.querySelector('[data-save]').onclick = () => saveToArchive(row.card_url, { category: 'members', title: `بطاقة منخرط ${code(row)} — ${row.full_name}`, sourceKey: 'card:' + row.id, date: row.paid_at });
    el.querySelector('[data-dl]').onclick = () => downloadUrl(row.card_url, name + '.png');
    el.querySelector('[data-wa]').onclick = () => shareImage(row.card_url, name + '.png', `السلام عليكم ${row.full_name}، هذه بطاقة منخرطك رقم ${code(row)}.`, row.phone);
    el.querySelector('[data-regen]').onclick = async () => { close(); if (await regenerate(row.id)) showCard(store.members.find((x) => x.id === row.id) || row); };
  } catch (e) { console.error(e); toast('تعذر فتح البطاقة: ' + (e.message || e), 'err'); }
}

export async function showReceipt(m) {
  if (!m.paid) return toast('يُصدر الوصل بعد تسجيل أداء الواجب', 'err');
  try {
    const row = await ensured(m), name = `وصل-${code(row)}`;
    const { el, close } = viewer('<i class="fa-solid fa-receipt"></i> وصل أداء واجب الانخراط', row.invoice_img_url,
      'محفوظ بصيغتين: PDF وصورة',
      `<button data-wa class="btn bg-tyadGreen text-white"><i class="fa-brands fa-whatsapp"></i> ${m.phone ? 'واتساب' : 'واتساب'}</button><button data-dl class="btn bg-tyadBlue text-white"><i class="fa-solid fa-download"></i> تحميل PDF</button>
       <a data-png class="col-span-2 text-center text-xs text-tyadBlue underline cursor-pointer">تحميل نسخة الصورة (PNG)</a>`);
    el.querySelector('[data-save]').onclick = () => saveToArchive(row.invoice_pdf_url, { category: 'members', title: `وصل انخراط ${code(row)} — ${row.full_name}`, sourceKey: `receipt:${row.id}:${row.paid_at}`, date: row.paid_at });
    el.querySelector('[data-dl]').onclick = () => downloadUrl(row.invoice_pdf_url, name + '.pdf');
    el.querySelector('[data-png]').onclick = () => downloadUrl(row.invoice_img_url, name + '.png');
    el.querySelector('[data-wa]').onclick = () => shareImage(row.invoice_img_url, name + '.png', `السلام عليكم ${row.full_name}، هذا وصل أداء واجب الانخراط رقم ${code(row)}.`, row.phone);
    el.querySelector('[data-regen]').onclick = async () => { close(); if (await regenerate(row.id)) showReceipt(store.members.find((x) => x.id === row.id) || row); };
  } catch (e) { console.error(e); toast('تعذر فتح الوصل: ' + (e.message || e), 'err'); }
}