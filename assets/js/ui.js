import { sb } from './supabase.js';

export const toDateInput = (d) => (d ? dateOnly(d) : new Date().toLocaleDateString('sv-SE'));
export const fromDateInput = (v) => v || new Date().toLocaleDateString('sv-SE');
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = (d) => (d ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T12:00:00' : d).toLocaleDateString('ar-MA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('ar-MA', { dateStyle: 'short', timeStyle: 'short' }) : '');
export const waNum = (p) => { p = String(p || '').replace(/\D/g, ''); return p.startsWith('0') ? '212' + p.slice(1) : p.length === 9 ? '212' + p : p; };

export function toast(msg, type = 'ok') {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.append(t); }
  t.className = `fixed top-4 left-1/2 -translate-x-1/2 z-[100] px-5 py-3 rounded-xl shadow-2xl text-white font-bold text-sm flex items-center gap-2 ${type === 'err' ? 'bg-red-600' : 'bg-tyadDark'}`;
  t.innerHTML = `<i class="fa-solid ${type === 'err' ? 'fa-circle-xmark' : 'fa-circle-check'}"></i><span>${esc(msg)}</span>`;
  clearTimeout(t._h); t._h = setTimeout(() => t.remove(), 3200);
}
export const copyText = (t) => navigator.clipboard.writeText(t).then(() => toast('تم النسخ'));

export function busy(btn, on, label) {
  if (on) { btn._html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + (label || 'جارٍ المعالجة...'); }
  else { btn.disabled = false; btn.innerHTML = btn._html ?? btn.innerHTML; }
}

export async function upload(file, prefix) {
  if (!file) return null;
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const path = `${prefix}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('uploads').upload(path, file, { contentType: file.type });
  if (error) throw error;
  return sb.storage.from('uploads').getPublicUrl(path).data.publicUrl;
}

const scripts = {};
export const loadScript = (src) => (scripts[src] ??= new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s);
}));


let cached;
export async function loadSettings(force = false) {
  if (cached && !force) return cached;
  const { data } = await sb.from('settings').select('*').eq('id', 1).single();
  cached = data || { name: 'جمعية شباب تسيرة للتنمية', fee: 50 };
  return cached;
}
export function applyBrand(s) {
  document.querySelectorAll('[data-assoc-name]').forEach((e) => (e.textContent = s.name));
  document.querySelectorAll('[data-assoc-address]').forEach((e) => (e.textContent = s.address || ''));
  document.querySelectorAll('[data-logo]').forEach((e) => (e.innerHTML = s.logo ? `<img src="${esc(s.logo)}" crossorigin="anonymous" class="w-full h-full object-contain" alt="logo">` : ''));
}

// Attachment (image or PDF) link, opens in a new tab.
export const attachLink = (url, label = 'المرفق') => url
  ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="text-tyadBlue underline text-xs whitespace-nowrap"><i class="fa-solid ${/\.pdf($|\?)/i.test(url) ? 'fa-file-pdf' : 'fa-image'}"></i> ${label}</a>` : '<span class="text-slate-300">—</span>';
// <input type=datetime-local> helpers (local time <-> ISO)
export const toLocalInput = (d) => { const x = new Date(d || Date.now()); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : new Date().toISOString());

// ---- phones: +212 6 12-34-56-78  ->  0612345678 (the database enforces the same rule) ----
export function normalizePhone(p) {
  let v = String(p ?? '').replace(/[\s\-.()]/g, '');
  if (/^(\+|00)212/.test(v)) v = '0' + v.replace(/^(\+|00)212/, '').replace(/^0/, '');
  else if (/^212\d{9}$/.test(v)) v = '0' + v.slice(3);
  return v;
}
// ---- dates ----
export const dateOnly = (d) => (!d ? '' : /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : new Date(d).toLocaleDateString('sv-SE'));
export const fmtStamp = (d) => (d ? new Date(d).toLocaleString('sv-SE').slice(0, 16) : '');
// ---- files ----
export async function downloadUrl(url, filename) {
  try {
    const blob = await (await fetch(url)).blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch { window.open(url, '_blank'); }
}
// WhatsApp has NO link that opens a chat AND attaches a file (wa.me only accepts a number + text).
//  - number known  -> open that exact chat with the message + link to the file (WhatsApp shows the preview); no chat picking needed.
//  - number unknown -> phone share sheet with the real file: the person picks WhatsApp and the chat.
// Copies the person's number, then opens the phone's share sheet with the REAL file.
// Pick WhatsApp, then paste the number into the search box to find the chat.
export async function shareImage(url, filename, text, phone) {
  if (phone) {
    // 0612345678 / +212612345678 / 00212612345678  ->  612345678
    const local = String(phone).replace(/\D/g, '').replace(/^(00)?212/, '').replace(/^0+/, '');
    navigator.clipboard?.writeText(local)
      .then(() => toast('تم نسخ الرقم — الصقه في بحث واتساب'))
      .catch(() => {});
  }
  return shareFileNative(url, filename, text);
}
// Real file through the native share sheet (user chooses app + chat). Falls back to a plain wa.me link without a number.
const blobCache = new Map();
export const prefetchFile = (url) => {
  if (!blobCache.has(url)) blobCache.set(url, fetch(url).then((r) => r.blob()).catch(() => null));
};

// Real file through the native share sheet. If the device can't share files (PC),
// the file is downloaded and WhatsApp opens WITHOUT a link, so you attach it manually.
export async function shareFileNative(url, filename, text) {
  prefetchFile(url);
  const blob = await blobCache.get(url);   // already downloaded, so the tap is still "fresh"
  try {
    if (blob) {
      const file = new File([blob], filename, { type: blob.type || 'application/pdf' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    }
  } catch (e) { if (e?.name === 'AbortError') return; }
  await downloadUrl(url, filename);
  toast('تم تنزيل الملف — أرفقه في محادثة واتساب');
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}