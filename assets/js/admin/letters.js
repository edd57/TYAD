// Official A4 documents (طلب، مراسلة، دعوة، إعلان) with live preview, print and PDF.
import { esc, loadScript, loadSettings, toast, busy, fmtDate, toDateInput } from '../ui.js';
import { loadBoard, store } from './store.js';
import { saveToArchive } from './archive-save.js';
import { icon, pageHeader } from './ds.js';

const H2C = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const FONT = 'https://fonts.googleapis.com/css2?family=Scheherazade+New:wght@400;700&family=Noto+Sans+Tifinagh&display=swap';
const KEY = 'tyad-letters';
const closing = 'وفي انتظار ردكم الإيجابي، تقبلوا منا فائق التقدير والاحترام.';

const TYPES = {
  request: { label: 'طلب', to: 'السيد رئيس جماعة ...', subject: 'طلب ...', body: 'يشرفني أن أتقدم إلى سيادتكم بهذا الطلب قصد ...', closing },
  letter: { label: 'مراسلة', to: 'السيد ...', subject: '...', body: 'يشرفنا أن نراسلكم بخصوص ...', closing: 'وتقبلوا منا فائق التقدير والاحترام.' },
  invite: { label: 'دعوة', to: 'السيد(ة) ...', subject: 'دعوة لحضور ...', body: 'يسرنا أن ندعوكم لحضور ... وذلك يوم ... على الساعة ... بـ ...', closing: 'وحضوركم يشرفنا. وتقبلوا فائق التقدير والاحترام.' },
  notice: { label: 'إعلان', to: '', subject: '', body: 'تعلن الجمعية إلى علم كافة المنخرطين والساكنة أنه ...\nوالدعوة عامة.', closing: '' },
};

const CSS = `.doc{width:794px;min-height:1122px;background:#fff;color:#000;padding:56px 64px;box-sizing:border-box;display:flex;flex-direction:column;direction:rtl;font-size:19px;line-height:1.9}
.doc,.doc *{font-family:'Sakkal Majalla','Scheherazade New',serif}
.doc{font-size:21px;line-height:1.75}
.doc p{margin:0}.doc .row{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}
.doc .head{display:grid;grid-template-columns:1fr auto 1fr;gap:18px;align-items:center;text-align:center;font-size:20px;line-height:1.45}
.doc .head img{width:92px;height:92px;object-fit:contain;grid-column:2;grid-row:1}
.doc .head .ar{grid-column:1;grid-row:1;justify-self:start}.doc .head .tz{grid-column:3;grid-row:1;justify-self:end}
.doc .head .tz p,.doc .head .tz{font-family:'Noto Sans Tifinagh',sans-serif;font-size:11.5px;line-height:29px}
.doc .head p:first-child{border-bottom:1px solid #bbb;padding-bottom:4px;margin-bottom:4px}
.doc .rule{height:3px;width:62%;margin:14px auto 22px;background:linear-gradient(90deg,transparent,#bbb 20%,#bbb 80%,transparent)}
.doc .blue{color:#1668b8;text-align:center;font-weight:700;font-size:28px;line-height:1.5}
.doc .point{color:#0f4c81;font-weight:700;text-indent:0;margin-top:10px}
.doc .foot{margin-top:auto;padding-top:24px;text-align:center;font-size:15px}.doc .foot .rule{margin:0 auto 6px}
.doc .center{text-align:center}.doc .bold{font-weight:700}
.doc .body p{text-align:justify;text-indent:40px;white-space:pre-wrap;overflow-wrap:anywhere}
.doc .sign{align-self:flex-end;text-align:center;min-width:230px;margin-top:28px}
.doc .marks{position:relative;height:120px;display:flex;align-items:center;justify-content:center}
.doc .marks img{position:absolute;max-height:115px;max-width:220px}`;

function sheet(d, s) {
  const date = `<p>حرر بـ${esc(d.place)} في: ${esc(fmtDate(d.date))}</p>`;
  const head = d.head ? `<div class="head"><div class="ar"><p>المملكة المغربية</p><p>${esc(s.name)}</p></div>${s.logo ? `<img src="${esc(s.logo)}" crossorigin="anonymous" alt="">` : ''}<div class="tz" dir="ltr"><p>ⵜⴰⴳⵍⴷⵉⵜ ⵏ ⵍⵎⵖⵔⵉⴱ</p><p>${esc(d.tz)}</p></div></div><div class="rule"></div>${d.ref ? `<p>عدد: ${esc(d.ref)}</p>` : ''}` : '';
  const foot = d.head ? `<div class="foot"><div class="rule"></div>${esc(s.address || '')}</div>` : '';
  const paras = d.body.split('\n').filter((l) => l.trim()).map((l) => (/^\s*[•-]/.test(l) ? `<p class="point">• ${esc(l.replace(/^\s*[•-]\s*/, ''))}</p>` : `<p>${esc(l)}</p>`)).join('');
  const sign = `<div class="sign"><p class="bold">${esc(d.signer)}</p><p>${esc(d.signerName)}</p><div class="marks">${d.stamp && s.stamp ? `<img src="${esc(s.stamp)}" crossorigin="anonymous" alt="">` : ''}${d.sig && s.president_signature ? `<img src="${esc(s.president_signature)}" crossorigin="anonymous" alt="">` : ''}</div></div>`;
  if (d.type === 'notice') {
    const day = d.date ? new Date(d.date + 'T12:00:00').toLocaleDateString('ar-MA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
    return `<div class="doc">${head}<div class="blue"><p>${esc(d.kind)}</p><p>${esc(day)}</p>${d.subject ? `<p style="margin-top:16px;white-space:pre-wrap">${esc(d.subject)}</p>` : ''}</div><div class="body" style="margin-top:24px">${paras}</div>${sign}${foot}</div>`;
  }
  const from = d.head ? '' : `<div class="bold">${d.from.split('\n').map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
  return `<div class="doc">${head}<div class="row">${from || '<div></div>'}${date}</div>
    <div class="center bold" style="margin:26px 0"><p>إلى</p><p>${esc(d.to)}</p></div>
    <p><b><u>الموضوع:</u></b> ${esc(d.subject)}</p>${d.attach ? `<p><b><u>المرفقات:</u></b> ${esc(d.attach)}</p>` : ''}
    <p class="center" style="margin-top:18px">سلام تام بوجود مولانا الإمام،</p><p class="bold">وبعد،</p>
    <div class="body">${paras}<p>${esc(d.closing)}</p></div>${sign}${foot}</div>`;
}

export function mount(root) {
  const field = (k, l, extra = '') => `<label data-f="${k}" class="block ${extra}"><span class="lbl">${l}</span><input name="${k}" class="inp"></label>`;
  const area = (k, l, rows) => `<label data-f="${k}" class="block"><span class="lbl">${l}</span><textarea name="${k}" rows="${rows}" class="inp"></textarea></label>`;
  const check = (k, l) => `<label data-f="${k}" class="flex items-center gap-2 text-xs font-bold"><input type="checkbox" name="${k}"> ${l}</label>`;
  if (!document.getElementById('letterCss')) document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${FONT}"><style id="letterCss">${CSS}</style>`);
  root.innerHTML = `<div class="space-y-4">
    ${pageHeader({
      iconName: 'file-pen',
      title: 'الوثائق الرسمية',
      subtitle: 'تحرير الطلبات والمراسلات والدعوات والإعلانات مع معاينة مباشرة',
    })}
    <div class="grid lg:grid-cols-2 gap-4 items-start">
      <form class="card !p-4 sm:!p-5 space-y-3">
        <div class="flex flex-wrap gap-2">${Object.entries(TYPES).map(([k, t]) => `<button type="button" data-type="${k}" class="btn btn-secondary">${t.label}</button>`).join('')}</div>
        <div class="flex flex-wrap gap-4">${check('head', 'ترويسة الجمعية')}${check('stamp', 'إضافة الختم')}${check('sig', 'إضافة توقيع الرئيس')}</div>
        ${area('from', 'المرسل (الاسم، رقم البطاقة، العنوان، الهاتف)', 3)}
        <div class="grid grid-cols-2 gap-2">${field('place', 'حرر بـ')}<label class="block"><span class="lbl">التاريخ</span><input type="date" name="date" class="inp"></label></div>
        ${field('tz', 'اسم الجمعية بتيفيناغ (اختياري)')}${field('kind', 'نوع الإعلان (إعلان، بلاغ إخباري...)')}${field('ref', 'العدد (اختياري)')}${field('to', 'المرسل إليه')}${field('subject', 'الموضوع / العنوان')}${field('attach', 'المرفقات (اختياري)')}
        ${area('body', 'النص (كل سطر فقرة)', 7)}${area('closing', 'الخاتمة', 2)}
        <div class="grid grid-cols-2 gap-2">${field('signer', 'صفة الموقع')}${field('signerName', 'اسم الموقع')}</div>
        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          <button type="button" data-pdf class="btn btn-pdf">${icon('pdf', 'w-4 h-4')}<span>تحميل PDF</span></button>
          <button type="button" data-save class="btn btn-add">${icon('archive', 'w-4 h-4')}<span>حفظ في الأرشيف</span></button>
          <button type="button" data-print class="btn btn-print">${icon('printer', 'w-4 h-4')}<span>طباعة</span></button>
          <button type="button" data-reset class="btn btn-secondary">${icon('trash-2', 'w-4 h-4')}<span>إفراغ النموذج</span></button>
        </div>
      </form>
      <div data-view class="overflow-hidden shadow-md rounded-2xl border border-slate-200 bg-white lg:sticky lg:top-24"><div data-paper style="width:794px;transform-origin:top right"></div></div>
    </div>
  </div>`;

  const form = root.querySelector('form'), view = root.querySelector('[data-view]'), paper = root.querySelector('[data-paper]');
  let saved = {}, settings = {}, type = 'request';
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}

  const defaults = () => ({ ...TYPES[type], head: true, stamp: true, sig: true, from: '', place: 'تسيرة', date: toDateInput(), ref: '', attach: '', tz: 'ⵜⴰⵎⵙⵎⵓⵏⵜ ⵏ ⵉⵎⵥⵥⵢⴰⵏⵏ ⵏ ⵜⴰⵙⵙⵉⵔⴰ ⵉ ⵜⵏⴼⵍⵉⵜ', kind: 'إعلان',
    signer: 'رئيس الجمعية', signerName: store.board.find((b) => b.board_position === 'الرئيس')?.full_name || '' });
  const read = () => Object.fromEntries([...form.elements].filter((e) => e.name).map((e) => [e.name, e.type === 'checkbox' ? e.checked : e.value]));
  const fit = () => { if (!view.clientWidth) return; const z = view.clientWidth / 794; paper.style.transform = `scale(${z})`; view.style.height = paper.offsetHeight * z + 'px'; };
  function render() {
    const d = { ...read(), type };
    const show = { from: !d.head && type !== 'notice', to: type !== 'notice', attach: type !== 'notice', closing: type !== 'notice', ref: d.head, tz: d.head, kind: type === 'notice' };
    Object.entries(show).forEach(([k, on]) => form.querySelector(`[data-f="${k}"]`).classList.toggle('hidden', !on));
    paper.innerHTML = sheet(d, settings);
    saved[type] = d;
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
    fit();
  }
  function select(t) {
    type = t;
    const v = { ...defaults(), ...saved[t] };
    [...form.elements].forEach((e) => { if (e.name) e[e.type === 'checkbox' ? 'checked' : 'value'] = v[e.name] ?? ''; });
    form.querySelectorAll('[data-type]').forEach((b) => { b.classList.toggle('btn-add', b.dataset.type === t); b.classList.toggle('btn-secondary', b.dataset.type !== t); });
    render();
  }
  const ready = () => Promise.all([document.fonts.load('400 21px "Scheherazade New"', 'ا'), document.fonts.load('700 21px "Scheherazade New"', 'ا'), document.fonts.load('11.5px "Noto Sans Tifinagh"', 'ⵜ'),
    ...[...paper.querySelectorAll('img')].map((i) => i.decode().catch(() => {}))]);

  async function pdf(btn, archive) {
    busy(btn, true);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0';
    try {
      await ready(); await loadScript(H2C); await loadScript(JSPDF);
      host.innerHTML = paper.innerHTML; document.body.append(host);
      const c = await window.html2canvas(host.firstElementChild, { scale: 2, useCORS: true, backgroundColor: '#fff' });
      const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
      const k = Math.min(210 / c.width, 297 / c.height);
      doc.addImage(c.toDataURL('image/jpeg', 0.95), 'JPEG', (210 - c.width * k) / 2, 0, c.width * k, c.height * k);
      if (!archive) return doc.save(`${TYPES[type].label}-${form.elements.date.value}.pdf`);
      const d = read(), about = [d.subject || (type === 'notice' ? d.kind : ''), type === 'notice'].filter(Boolean).join(' — ');
      await saveToArchive(doc.output('blob'), { category: 'letters', title: `${about}`, date: d.date,
        sourceKey: ['letter', type, d.date, d.ref, d.to, d.subject].join('|') });
    } catch (e) { console.error(e); toast('تعذر إنشاء الملف', 'err'); }
    finally { host.remove(); busy(btn, false); }
  }
  function print() {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0';
    f.onload = async () => {
      const w = f.contentWindow;
      await w.document.fonts.ready;
      await Promise.all([...w.document.images].map((i) => i.decode().catch(() => {})));
      w.onafterprint = () => f.remove();
      w.focus(); w.print();
    };
    f.srcdoc = `<!doctype html><html dir="rtl"><head><link rel="stylesheet" href="${FONT}"><style>${CSS}@page{size:A4;margin:14mm 0}body{margin:0}.doc{min-height:265mm;padding-top:0;padding-bottom:0}</style></head><body>${paper.innerHTML}</body></html>`;
    document.body.append(f);
  }

  form.oninput = render;
  form.onsubmit = (e) => e.preventDefault();
  form.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.type) select(b.dataset.type);
    else if ('pdf' in b.dataset) pdf(b);
    else if ('save' in b.dataset) pdf(b, true);
    else if ('print' in b.dataset) print();
    else if (confirm('إفراغ هذا النموذج؟')) { delete saved[type]; select(type); }
  };
  new ResizeObserver(fit).observe(view);

  let started = false;
  return { show: async () => { settings = await loadSettings(); if (!started) { await loadBoard(); started = true; select(type); } else render(); } };
}
