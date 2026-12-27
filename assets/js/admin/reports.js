// Shared generator for official A4 Arabic documents (donation statements, expense reports, activity reports).
// Built from rendered HTML (so Arabic shapes correctly) -> html2canvas -> jsPDF, then stored in Supabase Storage.
import { sb } from '../supabase.js';
import { esc, loadScript, loadSettings, applyBrand, fmtDate } from '../ui.js';
import { loadBoard, store } from './store.js';

const H2C = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
export let PAGE_W = 794, PAGE_H = 1123;   // A4 portrait at 96 dpi
export const setLandscape = (on) => { PAGE_W = on ? 1123 : 794; PAGE_H = on ? 794 : 1123; };

// ---------- amount in Arabic words (dirhams) ----------
const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUND = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
function below1000(n) {
  const p = [], h = Math.floor(n / 100), r = n % 100;
  if (h) p.push(HUND[h]);
  if (r) { if (r < 20) p.push(ONES[r]); else { const o = r % 10, t = Math.floor(r / 10); p.push(o ? ONES[o] + ' و' + TENS[t] : TENS[t]); } }
  return p.join(' و');
}
function scale(n, one, two, few, many) {   // n of a scale word (ألف / مليون)
  if (n === 1) return one; if (n === 2) return two;
  if (n <= 10) return below1000(n) + ' ' + few;
  return below1000(n) + ' ' + (n % 100 === 0 ? one : many);   // مائة ألف (not ألفا)
}
export function amountWords(num) {
  num = Math.round(Number(num) * 100) / 100;
  let dh = Math.floor(num), cts = Math.round((num - dh) * 100);
  const parts = [];
  const mil = Math.floor(dh / 1e6), th = Math.floor((dh % 1e6) / 1000), rest = dh % 1000;
  if (mil) parts.push(scale(mil, 'مليون', 'مليونان', 'ملايين', 'مليونا'));
  if (th) parts.push(scale(th, 'ألف', 'ألفان', 'آلاف', 'ألفا'));
  if (rest) parts.push(below1000(rest));
  let out = dh === 1 ? 'درهم واحد' : dh === 2 ? 'درهمان' : (parts.join(' و') || 'صفر') + (dh >= 3 && dh <= 10 ? ' دراهم' : ' درهم');
  if (cts) out += ' و' + below1000(cts) + ' سنتيم';
  return out;
}

// ---------- layout ----------
const sectionTitle = (t) => `<div style="display:flex;align-items:center;gap:8px;margin:22px 0 10px"><span style="width:6px;height:20px;background:#F37021;display:inline-block"></span><span style="font-size:15px;font-weight:900;color:#123D73;line-height:1.5">${esc(t)}</span><span style="flex:1;height:1px;background:#e2e8f0"></span></div>`;
export const section = sectionTitle;
/** label/value table. rows: [label, htmlValue, {wide}] — values are trusted HTML (callers escape). */
export const infoTable = (rows) => `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows.filter(Boolean).map(([l, v], i) =>
  `<tr style="background:${i % 2 ? '#F8FAFC' : '#fff'}"><td style="width:30%;padding:9px 12px;border:1px solid #e2e8f0;background:#EEF4FB;color:#123D73;font-weight:800;line-height:1.7;vertical-align:top;white-space:normal;text-wrap:wrap;overflow-wrap:break-word;">${esc(l)}</td><td style="padding:9px 12px;border:1px solid #e2e8f0;line-height:1.8;vertical-align:top;font-weight:600;white-space:normal;text-wrap:wrap;overflow-wrap:break-word;">${v || '—'}</td></tr>`).join('')}</table>`;
export const paragraph = (t) => `<p style="font-size:15px;line-height:2.1;margin:0 0 8px;text-align:justify">${t}</p>`;

/** One signature block: role, name, then the association stamp over the signature image. */
export const signBlock = (s, sign, signatureUrl) => `<div style="text-align:center;min-width:240px"><div style="font-size:14px;font-weight:900;color:#123D73;line-height:1.6">${esc(sign.role)}</div><div style="font-size:12px;color:#64748b;line-height:1.6">${esc(sign.name || '')}</div>
          <div style="position:relative;height:96px;display:flex;align-items:center;justify-content:center">${s.stamp ? `<img src="${esc(s.stamp)}" crossorigin="anonymous" style="position:absolute;height:104px;opacity:.85" alt="">` : ''}${signatureUrl ? `<img src="${esc(signatureUrl)}" crossorigin="anonymous" style="position:relative;max-height:70px" alt="">` : ''}</div></div>`;

/**
 * One A4 page: letterhead (logo + association), title band, body, signature block(s), footer.
 * `sign` = a single signer (treasurer's signature image); `signs` = [{ sign, signature }, ...] for several signers side by side.
 */
export function pageHtml({ s, title, ref, dateText, body, sign, signs, pageNo, pages, footNote }) {
  const logo = s.logo ? `<img src="${esc(s.logo)}" crossorigin="anonymous" style="width:100%;height:100%;object-fit:contain" alt="">` : '';
  const signRow = signs?.length
    ? `<div style="padding:0 44px 14px"><div style="font-size:12px;color:#64748b;line-height:1.9;margin-bottom:6px">${esc(footNote || '')}</div><div style="display:flex;justify-content:space-around;align-items:flex-end;border-top:2px solid #E2E8F0;padding-top:12px">${signs.map((x) => signBlock(s, x.sign, x.signature)).join('')}</div></div>`
    : sign ? `<div style="padding:0 44px 14px"><div style="display:flex;justify-content:space-between;align-items:flex-end;border-top:2px solid #E2E8F0;padding-top:12px">
        <div style="font-size:12px;color:#64748b;line-height:1.9">${esc(footNote || '')}</div>
        ${signBlock(s, sign, s.signature)}</div></div>` : '';
  return `<div style="width:${PAGE_W}px;height:${PAGE_H}px;background:#fff;direction:rtl;font-family:Cairo,sans-serif;color:#1E293B;position:relative;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column">
    <div style="height:10px;background:linear-gradient(90deg,#1D63B8 0%,#1EA83C 50%,#F37021 100%)"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;padding:22px 44px 16px;border-bottom:2px solid #E2E8F0">
      <div style="display:flex;align-items:center;gap:16px"><div style="width:84px;height:84px;display:flex;align-items:center;justify-content:center">${logo}</div>
        <div><div style="font-size:22px;font-weight:900;color:#123D73;line-height:1.5">${esc(s.name)}</div><div style="font-size:12px;font-weight:700;color:#1D63B8;line-height:1.5;letter-spacing:.3px">TASSIRA YOUTH ASSOCIATION FOR DEVELOPMENT</div><div style="font-size:12px;color:#64748b;line-height:1.6">${esc(s.address || '')}</div></div></div>
      <div style="text-align:left;font-size:12px;color:#64748b;line-height:1.9"><div>${esc(dateText)}</div><div style="font-family:monospace;font-weight:700;color:#123D73;direction:ltr">${esc(ref)}</div></div></div>
    <div style="margin:22px 44px 0;background:linear-gradient(135deg,#123D73 0%,#1D63B8 70%,#1EA83C 100%);color:#fff;text-align:center;padding:13px 10px"><span style="font-size:23px;font-weight:900;line-height:1.6">${esc(title)}</span></div>
    <div data-body style="flex:1;padding:6px 44px 0;overflow:hidden">${body}</div>
    ${signRow}
    <div style="background:#123D73;color:#fff;display:flex;justify-content:space-between;padding:9px 44px;font-size:11px;line-height:1.6"><span>${esc(s.name)} — معاً من أجل تنمية شاملة ومستدامة</span><span>صفحة ${pageNo} / ${pages}</span></div>
  </div>`;
}

export async function signerFor(role = 'أمين المال') {
  const s = await loadSettings(); await loadBoard();
  const m = store.board.find((b) => b.board_position === role);
  return { role: 'توقيع وطبع ' + role, name: m?.full_name || (role === 'أمين المال' ? s.treasurer : s.president) || '' };
}
export const today = () => fmtDate(new Date());
export const refCode = (prefix, id) => `${prefix}-${String(id).replace(/-/g, '').slice(0, 8).toUpperCase()}`;

const imagesReady = (root) => Promise.all([...root.querySelectorAll('img')].map((i) => (i.complete && i.naturalWidth ? 1 : new Promise((r) => { i.onload = i.onerror = r; }))));
const toBlob = (c, type = 'image/png') => new Promise((r) => c.toBlob(r, type));

export async function ensureFonts() {
  await Promise.all(['400', '600', '700', '800', '900'].map((w) => document.fonts.load(`${w} 16px Cairo`)));
  await document.fonts.ready;
}

/** pages: array of full-page HTML strings. Returns { pdf: Blob, preview: Blob (PNG of page 1) }. */
export async function renderPages(pages) {
  await Promise.all([loadScript(H2C), loadScript(JSPDF)]);
  const s = await loadSettings();
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W}px;background:#fff;direction:rtl`;
  host.innerHTML = pages.map((p) => `<div data-pg>${p}</div>`).join('');
  document.body.append(host);
  try {
    applyBrand(s);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await ensureFonts(); await imagesReady(host);
    
    const land = PAGE_W > PAGE_H;
    const pdf = new window.jspdf.jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });

    let preview;
    const els = [...host.querySelectorAll('[data-pg]')];
    for (let i = 0; i < els.length; i++) {
      const canvas = await window.html2canvas(els[i], { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false, width: PAGE_W, height: PAGE_H });
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, land ? 297 : 210, land ? 210 : 297);
      if (i === 0) preview = await toBlob(canvas);
    }
    return { pdf: pdf.output('blob'), preview };
  } finally { host.remove(); }
}

export async function putDoc(path, blob, type) {
  const { error } = await sb.storage.from('uploads').upload(path, blob, { contentType: type, upsert: true, cacheControl: '60' });
  if (error) throw error;
  return sb.storage.from('uploads').getPublicUrl(path).data.publicUrl + '?v=' + Date.now();
}
/** Render + upload, returns { pdfUrl, imgUrl }. */
export async function buildAndStore(base, pages) {
  const { pdf, preview } = await renderPages(pages);
  const [pdfUrl, imgUrl] = await Promise.all([putDoc(`${base}.pdf`, pdf, 'application/pdf'), putDoc(`${base}.png`, preview, 'image/png')]);
  return { pdfUrl, imgUrl };
}
