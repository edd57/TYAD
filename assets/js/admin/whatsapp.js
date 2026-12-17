import { esc, waNum } from '../ui.js';
import { loadMembers, approved } from './store.js';

const TPL = [['ترحيب وتأكيد الانخراط', 'مرحباً {الاسم}، نرحب بك في جمعية شباب تسيرة للتنمية. تم تأكيد انخراطك. شكراً لك 🌿'],
  ['تذكير بأداء الواجب', 'السلام عليكم {الاسم}، نذكركم بأداء واجب الانخراط السنوي لدى أمين المال. شكراً لتعاونكم.'],
  ['دعوة لاجتماع / جمع عام', 'السلام عليكم {الاسم}، ندعوكم لحضور الاجتماع / الجمع العام. المرجو الحضور.']];
export function mount(el) {
  el.innerHTML = `<div class="card space-y-3"><h2 class="font-black text-tyadDark"><i class="fa-brands fa-whatsapp text-tyadGreen"></i> الإرسال السريع عبر واتساب</h2>
    <div class="grid sm:grid-cols-2 gap-3"><div><label class="lbl">القالب</label><select id="tpl" class="inp">${TPL.map((t, i) => `<option value="${i}">${t[0]}</option>`).join('')}</select></div>
    <div><label class="lbl">المستلمون</label><select id="f" class="inp"><option value="">الجميع</option><option value="0">غير المؤدين</option><option value="1">المؤدون</option></select></div></div>
    <div><label class="lbl">النص ({الاسم} يُعوَّض تلقائياً)</label><textarea id="txt" rows="3" class="inp"></textarea></div><div id="list" class="divide-y"></div></div>`;
  const q = (s) => el.querySelector(s);
  const render = () => { const f = q('#f').value;
    q('#list').innerHTML = approved().filter((m) => m.phone && (f === '' || String(m.paid ? 1 : 0) === f)).map((m) => `<div class="flex items-center justify-between py-2"><span class="text-sm font-bold">${esc(m.full_name)}</span><a target="_blank" class="btn bg-tyadGreen text-white text-xs !py-1.5" href="https://wa.me/${waNum(m.phone)}?text=${encodeURIComponent(q('#txt').value.replace(/{الاسم}/g, m.full_name))}">إرسال</a></div>`).join('') || '<p class="py-6 text-center text-slate-400 text-sm">لا مستلمين</p>'; };
  q('#tpl').onchange = () => { q('#txt').value = TPL[q('#tpl').value][1]; render(); };
  q('#txt').oninput = render; q('#f').onchange = render;
  q('#txt').value = TPL[0][1];
  return { show: async () => { await loadMembers(); render(); } };
}
