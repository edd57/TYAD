// Preview modal for a stored report (donation statement / expense report / activity report).
import { esc, downloadUrl, shareImage, prefetchFile } from '../ui.js';
import { modal } from './modal.js';

export function openDocViewer({ title, imgUrl, pdfUrl, name, waText, phone, onRegen }) {
  const { el, close } = modal(`<h3 class="font-black text-tyadDark mb-3">${title}</h3>
    <div class="bg-slate-100 rounded-xl p-3"><img src="${esc(imgUrl)}" alt="" class="block mx-auto w-full max-w-sm border border-slate-200 bg-white"></div>
    <p class="text-[11px] text-slate-500 text-center mt-2">وثيقة A4 بصيغة PDF — الصورة أعلاه معاينة للصفحة الأولى</p>
    <div class="grid grid-cols-2 gap-2 mt-4">
      <button data-wa class="btn bg-tyadGreen text-white"><i class="fa-brands fa-whatsapp"></i> ${phone ? 'واتساب' : 'واتساب (اختيار المحادثة)'}</button>
      <button data-dl class="btn bg-tyadBlue text-white"><i class="fa-solid fa-file-pdf"></i> تحميل PDF</button>
      <a data-png class="col-span-2 text-center text-xs text-tyadBlue underline cursor-pointer">تحميل معاينة الصفحة الأولى (PNG)</a>
    </div>
    <button data-regen class="block mx-auto mt-3 text-xs text-slate-400 underline">إعادة إنشاء الوثيقة (بعد تغيير الشعار أو الختم مثلاً)</button>`, 'max-w-md');
    prefetchFile(pdfUrl);
  el.querySelector('[data-dl]').onclick = () => downloadUrl(pdfUrl, name + '.pdf');
  el.querySelector('[data-png]').onclick = () => downloadUrl(imgUrl, name + '.png');
  el.querySelector('[data-wa]').onclick = () => shareImage(pdfUrl, name + '.pdf', waText, phone);
  el.querySelector('[data-wafile]')?.addEventListener('click', () => shareFileNative(pdfUrl, name + '.pdf', waText));
  el.querySelector('[data-regen]').onclick = () => { close(); onRegen?.(); };
  return { el, close };
}
