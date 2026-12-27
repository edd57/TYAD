import { esc, toast, upload, waNum, normalizePhone, copyText, busy } from '../ui.js';
import { store, loadMembers, isActive } from './store.js';

const KEY = 'tyad-wa';   // draft + progress survive the phone reloading the page after a trip to WhatsApp
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

export function mount(el) {
  const st = saved(), sel = new Set(st.sel || []), sent = new Set(st.sent || []);
  let people = [], file = null, imgUrl = st.imgUrl || '', uploading = false, job = 0;
  el.innerHTML = `
  <div class="space-y-4">
    <div class="card space-y-3">
      <div><label class="lbl" for="waText">نص الرسالة</label>
        <textarea id="waText" rows="5" class="inp" placeholder="السلام عليكم {name}، ..."></textarea>
        <p class="text-xs text-slate-500 mt-1">اكتب <b dir="ltr">{name}</b> ليُعوَّض باسم كل منخرط.</p></div>
      <div><label class="lbl" for="waImg">صورة (اختياري)</label>
        <input id="waImg" type="file" accept="image/*" class="inp">
        <div id="imgBox" class="hidden mt-2 flex flex-wrap items-center gap-2"><img id="imgPrev" class="h-20 rounded-lg border" alt="">
          <button id="shareImg" class="btn btn-secondary hidden"><i class="fa-solid fa-share-nodes"></i> مشاركة الصورة نفسها</button>
          <button id="rmImg" class="btn btn-secondary">إزالة</button></div>
        <p class="text-xs text-slate-500 mt-1">في الإرسال واحداً تلو الآخر تُرسل الصورة كرابط داخل الرسالة.</p></div>
    </div>
    <div class="card space-y-3">
      <div class="grid sm:grid-cols-3 gap-2"><input id="waQ" class="inp sm:col-span-2" placeholder="بحث بالاسم أو الهاتف">
        <select id="waF" class="inp"><option value="">كل المنخرطين</option><option value="1">العضوية سارية</option><option value="0">غير مؤدى أو منتهية</option></select></div>
      <div class="flex flex-wrap gap-2">
        <button id="selAll" class="btn btn-secondary">تحديد الظاهرين</button>
        <button id="selNone" class="btn btn-secondary">إلغاء التحديد</button>
        <button id="copyNums" class="btn btn-secondary"><i class="fa-solid fa-copy"></i> نسخ الأرقام</button>
        <button id="vcf" class="btn btn-secondary"><i class="fa-solid fa-address-book"></i> تحميل جهات الاتصال</button></div>
      <button id="next" class="btn w-full bg-tyadGreen text-white"></button>
      <button id="reset" class="btn btn-secondary w-full">بدء إرسال جديد (مسح علامات الإرسال)</button>
    </div>
    <ul id="waList" class="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100"></ul>
  </div>`;
  const q = (s) => el.querySelector(s);
q('#waText').value = st.text || `السلام عليكم {name}،

اكتب رسالتك هنا.

جمعية شباب تسيرة للتنمية`;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ text: q('#waText').value, imgUrl, sel: [...sel], sent: [...sent] })); } catch {} };
  const message = (p) => [q('#waText').value.replaceAll('{name}', p ? p.name : '').trim(), imgUrl].filter(Boolean).join('\n\n');
  const link = (p) => `https://wa.me/${p.num}?text=${encodeURIComponent(message(p))}`;
  const chosen = () => people.filter((p) => sel.has(p.num));
  const queue = () => chosen().filter((p) => !sent.has(p.num));
  const visible = () => {
    const t = q('#waQ').value.trim().toLowerCase(), f = q('#waF').value;
    return people.filter((p) => (!t || (p.name + ' ' + p.phone).toLowerCase().includes(t)) && (!f || p.active === (f === '1')));
  };

  function render() {
    q('#waList').innerHTML = visible().map((p) => `<li class="flex items-center gap-3 px-3 py-2.5">
      <label class="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"><input type="checkbox" class="w-5 h-5 shrink-0" data-n="${p.num}" ${sel.has(p.num) ? 'checked' : ''}>
        <span class="min-w-0"><b class="block truncate text-sm text-tyadDark">${esc(p.name)}</b><span dir="ltr" class="text-xs text-slate-500">${esc(p.phone)}</span>
        ${sent.has(p.num) ? '<span class="text-xs text-tyadGreen font-bold mr-2">تم فتح المحادثة</span>' : ''}</span></label>
      <button data-send="${p.num}" class="btn bg-tyadGreen text-white shrink-0" aria-label="واتساب ${esc(p.name)}"><i class="fa-brands fa-whatsapp"></i></button></li>`).join('')
      || '<li class="py-10 text-center text-slate-400 font-bold">لا توجد نتائج</li>';
    const left = queue(), total = chosen().length, b = q('#next');
    b.disabled = uploading || !left.length;
    b.innerHTML = uploading ? 'جارٍ رفع الصورة...' : !total ? 'حدد المنخرطين للإرسال' : !left.length ? 'تم فتح كل المحادثات المحددة'
      : `<i class="fa-brands fa-whatsapp"></i> إرسال إلى ${esc(left[0].name)} (${total - left.length + 1} من ${total})`;
  }

  function open(p) {
    if (uploading) return toast('انتظر حتى يكتمل رفع الصورة', 'err');
    if (!message(p)) return toast('اكتب الرسالة أولاً', 'err');
    window.open(link(p), '_blank');
    sent.add(p.num); save(); render();
  }
  function showImg(src) {
    q('#imgBox').classList.toggle('hidden', !src); q('#imgPrev').src = src || '';
    q('#shareImg').classList.toggle('hidden', !(file && navigator.canShare?.({ files: [file] })));
  }

  q('#waText').oninput = save;
  q('#waImg').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const mine = ++job; file = f; imgUrl = ''; uploading = true; showImg(URL.createObjectURL(f)); render();
    try { const url = await upload(f, 'broadcast'); if (mine === job) imgUrl = url; }
    catch (err) { if (mine === job) { file = null; showImg(''); toast(err.message, 'err'); } }
    if (mine === job) { uploading = false; save(); render(); }
  };
  q('#rmImg').onclick = () => { job++; file = null; imgUrl = ''; uploading = false; q('#waImg').value = ''; showImg(''); save(); render(); };
  q('#shareImg').onclick = () => navigator.share({ files: [file], text: q('#waText').value.replaceAll('{name}', '').trim() })
    .catch((e) => { if (e.name !== 'AbortError') toast(e.message, 'err'); });
  q('#waQ').oninput = q('#waF').onchange = () => render();
  q('#selAll').onclick = () => { visible().forEach((p) => sel.add(p.num)); save(); render(); };
  q('#selNone').onclick = () => { sel.clear(); save(); render(); };
  q('#reset').onclick = () => { sent.clear(); save(); render(); };
  q('#next').onclick = () => { const p = queue()[0]; if (p) open(p); };
  q('#waList').onchange = (e) => { const n = e.target.dataset.n; if (!n) return; e.target.checked ? sel.add(n) : sel.delete(n); save(); render(); };
  q('#waList').onclick = (e) => { const b = e.target.closest('[data-send]'); if (b) open(people.find((p) => p.num === b.dataset.send)); };

  const need = () => { const c = chosen(); if (!c.length) toast('حدد المنخرطين أولاً', 'err'); return c; };
  q('#copyNums').onclick = () => { const c = need(); if (c.length) copyText(c.map((p) => '+' + p.num).join('\n')); };
  q('#vcf').onclick = () => {
    const c = need(); if (!c.length) return;
    const cards = c.map((p) => { const n = 'TYAD ' + p.name.replace(/[\r\n;,\\]/g, ' '); return `BEGIN:VCARD\r\nVERSION:3.0\r\nN:;${n};;;\r\nFN:${n}\r\nTEL;TYPE=CELL:+${p.num}\r\nEND:VCARD`; });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([cards.join('\r\n')], { type: 'text/vcard;charset=utf-8' })); a.download = 'tyad-contacts.vcf';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  showImg(imgUrl);

  return {
    async show() {
      busy(q('#next'), true, 'جارٍ التحميل...');
      await loadMembers();
      const byNum = new Map();   // one entry per phone number, preferring the active record
      for (const m of store.members) {
        if (m.status !== 'approved' || !m.phone) continue;
        const num = waNum(normalizePhone(m.phone)), active = isActive(m);
        if (num.length >= 9 && (!byNum.has(num) || (active && !byNum.get(num).active))) byNum.set(num, { num, active, name: m.full_name, phone: m.phone });
      }
      people = [...byNum.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
      render();
    },
  };
}
