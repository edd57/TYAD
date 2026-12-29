import { sb } from '../supabase.js';
import { toast, upload, loadSettings, applyBrand } from '../ui.js';
import { treasurerName, loadMembers, loadBoard } from './store.js';
import { icon, pageHeader } from './ds.js';

const F = ['name', 'address', 'fee', 'about_text', 'whatsapp_group', 'facebook_page', 'donations_note', 'bank', 'account_holder', 'rib'];
const B = ['donations_enabled', 'show_donations', 'rib_enabled'];

export function mount(el) {
  el.innerHTML = `<div class="space-y-4">
  ${pageHeader({
    iconName: 'settings',
    title: 'الإعدادات',
    subtitle: 'بيانات الجمعية، الحساب البنكي، صلاحيات المنخرطين والهوية البصرية',
  })}
  <div class="grid gap-4 lg:grid-cols-2">
    <div class="space-y-4">
      <div class="card !p-4 sm:!p-5 space-y-3">
        <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('landmark', 'w-4 h-4 text-tyadBlue')}<span>معلومات الجمعية</span></h3>
        <div><label class="lbl">اسم الجمعية</label><input data-k="name" class="inp"></div>
        <div><label class="lbl">المقر</label><input data-k="address" class="inp"></div>
        <div><label class="lbl">واجب الانخراط السنوي (درهم)</label><input data-k="fee" type="number" class="inp"></div>
        <div><label class="lbl">نبذة (من نحن)</label><textarea data-k="about_text" rows="3" class="inp"></textarea></div>
        <div><label class="lbl">رابط مجموعة واتساب</label><input data-k="whatsapp_group" dir="ltr" class="inp"></div>
        <div><label class="lbl">رابط صفحة فيسبوك</label><input data-k="facebook_page" dir="ltr" class="inp"></div>
        <p class="text-[11px] text-slate-500 flex items-center gap-1">${icon('info', 'w-3.5 h-3.5')}<span>أعضاء المكتب المسير يُدارون من تبويب «المنخرطون» (حقل المنصب في المكتب).</span></p>
      </div>
      <div class="card !p-4 sm:!p-5 space-y-3">
        <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('heart-handshake', 'w-4 h-4 text-tyadGreen')}<span>صندوق التبرعات</span></h3>
        <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" data-b="donations_enabled"> تفعيل صندوق التبرعات</label>
        <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" data-b="show_donations"> إظهار لائحة آخر التبرعات للعموم</label>
        <div><label class="lbl">رسالة أعلى صفحة التبرع</label><input data-k="donations_note" class="inp"></div>
      </div>
    </div>
    <div class="space-y-4">
      <div class="card !p-4 sm:!p-5 space-y-3">
        <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('building-2', 'w-4 h-4 text-tyadBlue')}<span>الحساب البنكي (RIB)</span></h3>
        <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" data-b="rib_enabled"> تفعيل التحويل البنكي</label>
        <div class="grid grid-cols-2 gap-3"><div><label class="lbl">البنك</label><input data-k="bank" class="inp"></div><div><label class="lbl">صاحب الحساب</label><input data-k="account_holder" class="inp"></div></div>
        <div><label class="lbl">RIB (24 رقماً)</label><input data-k="rib" dir="ltr" class="inp text-right"></div>
        <button id="save" class="btn btn-add w-full">${icon('save', 'w-4 h-4')}<span>حفظ كل الإعدادات</span></button>
      </div>
      <div class="card !p-4 sm:!p-5 space-y-3">
        <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('lock', 'w-4 h-4 text-indigo-600')}<span>ما يمكن للمنخرطين رؤيته</span></h3>
        ${Object.entries({ dashboard: 'الإحصائيات العامة', members: 'لائحة المنخرطين', activities: 'الأنشطة', donations: 'التبرعات', expenses: 'المصاريف', reports: 'تقارير الأنشطة والمصاريف', history: 'سجل العمليات' }).map(([k, l]) => `<label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" data-m="${k}"> ${l}</label>`).join('')}
        <button id="saveAccess" class="btn btn-add w-full">${icon('save', 'w-4 h-4')}<span>حفظ صلاحيات المنخرطين</span></button>
      </div>
      <div class="card !p-4 sm:!p-5 space-y-3">
        <h3 class="font-black text-tyadDark text-sm flex items-center gap-2">${icon('palette', 'w-4 h-4 text-tyadOrange')}<span>الشعار والختم والتوقيع</span></h3>
        <div><label class="lbl">الشعار</label><input id="logo" type="file" accept="image/*" class="text-xs"> <button type="button" data-clear="logo" class="text-xs text-tyadBlue underline">الشعار الافتراضي</button></div>
        <div><label class="lbl">الطبع (تُزال الخلفية البيضاء تلقائياً)</label><div class="flex flex-wrap items-center gap-2"><button type="button" data-gen="#1D63B8" class="btn bg-blue-50 text-tyadBlue text-xs !py-1.5">توليد أزرق</button><button type="button" data-gen="#c0392b" class="btn bg-red-50 text-red-600 text-xs !py-1.5">توليد أحمر</button><input id="stamp" type="file" accept="image/*" class="text-xs"><button type="button" data-clear="stamp" class="text-xs text-slate-500 underline">بدون</button></div></div>
        <div><label class="lbl">توقيع أمين المال</label><canvas id="sigCanvas" width="400" height="130" class="w-full border-2 border-dashed border-slate-300 rounded-xl bg-white"></canvas>
          <div class="flex gap-2 mt-2"><button type="button" id="sigClear" class="btn btn-secondary">مسح</button><button type="button" id="sigSave" class="btn bg-tyadGreen hover:bg-green-700 text-white text-xs !py-1.5">حفظ التوقيع</button><button type="button" data-clear="signature" class="text-xs text-slate-500 underline">إزالة</button></div></div>
        <div><label class="lbl">توقيع الرئيس</label><canvas id="sigCanvasP" width="400" height="130" class="w-full border-2 border-dashed border-slate-300 rounded-xl bg-white"></canvas>
          <div class="flex gap-2 mt-2"><button type="button" id="sigClearP" class="btn btn-secondary">مسح</button><button type="button" id="sigSaveP" class="btn bg-tyadGreen hover:bg-green-700 text-white text-xs !py-1.5">حفظ التوقيع</button><button type="button" data-clear="president_signature" class="text-xs text-slate-500 underline">إزالة</button></div>
          <p class="text-[11px] text-slate-500 mt-1 flex items-center gap-1">${icon('info', 'w-3.5 h-3.5')}<span>يظهر توقيعا الرئيس وأمين المال مع الطبع في صفحة الاعتماد الأخيرة من التقرير العام.</span></p></div>
      </div>
    </div>
  </div></div>`;

  const q = (s) => el.querySelector(s);
  let S = {};

  async function save(patch, msg = 'تم الحفظ') {
    const { error } = await sb.from('settings').update(patch).eq('id', 1);
    if (error) return toast(error.message, 'err');
    S = await loadSettings(true); applyBrand(S); toast(msg);
  }
  q('#save').onclick = () => {
    const p = {}; F.forEach((k) => (p[k] = q(`[data-k=${k}]`).value)); p.fee = Number(p.fee || 0); B.forEach((k) => (p[k] = q(`[data-b=${k}]`).checked));
    save(p);
  };
  q('#saveAccess').onclick = () => save({ member_access: Object.fromEntries([...el.querySelectorAll('[data-m]')].map((c) => [c.dataset.m, c.checked])) });
  el.addEventListener('click', (e) => { const c = e.target.closest('[data-clear]'); if (c) save({ [c.dataset.clear]: null }); });

  const toBlob = (cv) => new Promise((r) => cv.toBlob(r, 'image/png'));
  const brand = async (key, file) => { try { save({ [key]: await upload(file, 'branding') }); } catch (err) { toast(err.message, 'err'); } };
  q('#logo').onchange = (e) => e.target.files[0] && brand('logo', e.target.files[0]);
  q('#stamp').onchange = (e) => e.target.files[0] && removeWhite(e.target.files[0]).then((f) => brand('stamp', f));
  function removeWhite(file) {
    return new Promise((res) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height); for (let i = 0; i < d.data.length; i += 4) if (d.data[i] > 225 && d.data[i + 1] > 225 && d.data[i + 2] > 225) d.data[i + 3] = 0;
      x.putImageData(d, 0, 0); toBlob(c).then((b) => res(new File([b], 'stamp.png', { type: 'image/png' }))); }; img.src = URL.createObjectURL(file); });
  }
  el.querySelectorAll('[data-gen]').forEach((b) => (b.onclick = async () => {
    const col = b.dataset.gen, c = document.createElement('canvas'); c.width = c.height = 300; const x = c.getContext('2d'); x.strokeStyle = x.fillStyle = col; x.textAlign = 'center';
    x.lineWidth = 6; x.beginPath(); x.arc(150, 150, 140, 0, 7); x.stroke(); x.lineWidth = 2; x.beginPath(); x.arc(150, 150, 98, 0, 7); x.stroke();
    x.font = 'bold 22px Cairo'; x.fillText(S.name || '', 150, 95); x.font = '900 40px Cairo'; x.fillText('TYAD', 150, 158); x.font = 'bold 20px Cairo'; x.fillText('أمين المال', 150, 196); x.font = '16px Cairo'; x.fillText(treasurerName(), 150, 224);
    brand('stamp', new File([await toBlob(c)], 's.png', { type: 'image/png' }));
  }));
  function sigPad(canvasId, clearId, saveId, key) {
    const c = q(canvasId), x = c.getContext('2d'); let drawing = false; x.lineWidth = 2.5; x.lineCap = 'round'; x.strokeStyle = '#123D73';
    const pos = (e) => { const r = c.getBoundingClientRect(), t = e.touches ? e.touches[0] : e; return [(t.clientX - r.left) * c.width / r.width, (t.clientY - r.top) * c.height / r.height]; };
    const start = (e) => { drawing = true; x.beginPath(); x.moveTo(...pos(e)); e.preventDefault(); }, move = (e) => { if (!drawing) return; x.lineTo(...pos(e)); x.stroke(); e.preventDefault(); };
    ['mousedown', 'touchstart'].forEach((n) => c.addEventListener(n, start)); ['mousemove', 'touchmove'].forEach((n) => c.addEventListener(n, move)); ['mouseup', 'mouseleave', 'touchend'].forEach((n) => c.addEventListener(n, () => (drawing = false)));
    q(clearId).onclick = () => x.clearRect(0, 0, c.width, c.height);
    q(saveId).onclick = async () => brand(key, new File([await toBlob(c)], key + '.png', { type: 'image/png' }));
  }
  sigPad('#sigCanvas', '#sigClear', '#sigSave', 'signature');
  sigPad('#sigCanvasP', '#sigClearP', '#sigSaveP', 'president_signature');

  return { show: async () => { await loadMembers(); await loadBoard(); S = await loadSettings(true);
    F.forEach((k) => (q(`[data-k=${k}]`).value = S[k] ?? '')); B.forEach((k) => (q(`[data-b=${k}]`).checked = S[k] !== false && !!S[k])); el.querySelectorAll('[data-m]').forEach((c) => (c.checked = !!S.member_access?.[c.dataset.m])); } };
}
