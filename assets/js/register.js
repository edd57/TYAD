import { sb } from './supabase.js';
import { $, toast, upload, busy, copyText, normalizePhone } from './ui.js';
import { initSite } from './site.js';

const s = await initSite();
$('feeTxt').textContent = s.fee;
$('ribOff').classList.toggle('hidden', !!s.rib_enabled);
$('ribOn').classList.toggle('hidden', !s.rib_enabled);
$('bankName').textContent = s.bank || 'البنك';
$('bankHolder').textContent = s.account_holder || '';
$('ribNum').textContent = s.rib || '';
$('copyRib').onclick = () => copyText(s.rib);

$('fPhone').addEventListener('blur', () => ($('fPhone').value = normalizePhone($('fPhone').value)));
let photoFile = null;
$('photo').onchange = (e) => {
  photoFile = e.target.files[0];
  if (photoFile) $('photoPrev').innerHTML = `<img src="${URL.createObjectURL(photoFile)}" class="w-full h-full object-cover" alt="">`;
};
document.querySelectorAll('input[name=pm]').forEach((r) => (r.onchange = () =>
  $('bankBox').classList.toggle('hidden', document.querySelector('input[name=pm]:checked').value !== 'bank')));

$('regForm').onsubmit = async (e) => {
  e.preventDefault();
  const cin = $('fCin').value.trim().toUpperCase();
  if (!/^[A-Z]{1,2}\d{2,8}$/.test(cin)) return toast('رقم البطاقة الوطنية غير صحيح', 'err');
  const method = document.querySelector('input[name=pm]:checked').value;
  if (method === 'bank' && !s.rib_enabled) return toast('التحويل البنكي غير مفعل حالياً', 'err');
  const btn = $('sendBtn'); busy(btn, true, 'جارٍ الإرسال...');
  try {
    const id = crypto.randomUUID();
    const { error } = await sb.from('members').insert({
      id, full_name: $('fName').value.trim(), cin, phone: normalizePhone($('fPhone').value),
      birth_info: $('fBirth').value.trim(), job: $('fJob').value.trim(), address: $('fAddr').value.trim(),
      fee: s.fee, pay_method: method,
      photo_url: await upload(photoFile, 'photos'),
      receipt_url: method === 'bank' ? await upload($('receipt').files[0], 'receipts') : null,
    });
    if (error) throw error;
    $('refNo').textContent = 'TYAD-' + id.slice(0, 6).toUpperCase();
    $('formCard').classList.add('hidden'); $('done').classList.remove('hidden'); scrollTo(0, 0);
  } catch (err) { toast('خطأ: ' + err.message, 'err'); busy(btn, false); }
};
