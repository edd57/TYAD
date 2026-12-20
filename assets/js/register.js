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
const syncPm = () => {
  const v = document.querySelector('input[name=pm]:checked').value;
  $('bankBox').classList.toggle('hidden', v !== 'bank');
  $('memberBox').classList.toggle('hidden', v !== 'member');
};
document.querySelectorAll('input[name=pm]').forEach((r) => (r.onchange = syncPm));
$('tDate').value = new Date().toLocaleDateString('sv-SE'); $('tDate').max = $('tDate').value;
// suggest the board members' names (the field stays free text: any member can be named)
sb.from('board_members').select('full_name, board_position').order('board_order').then(({ data }) => {
  $('boardNames').innerHTML = (data || []).map((b) => `<option value="${b.full_name.replace(/"/g, '&quot;')}">${b.board_position || ''}</option>`).join('');
}).catch(() => {});

$('regForm').onsubmit = async (e) => {
  e.preventDefault();
  const cin = $('fCin').value.trim().toUpperCase();
  if (!/^[A-Z]{1,2}\d{2,8}$/.test(cin)) return toast('رقم البطاقة الوطنية غير صحيح', 'err');
  const method = document.querySelector('input[name=pm]:checked').value;
  if (method === 'bank' && !s.rib_enabled) return toast('التحويل البنكي غير مفعل حالياً', 'err');
  const t = { to: $('tTo').value.trim(), how: $('tHow').value, date: $('tDate').value, details: $('tDetails').value.trim(), proof: $('tProof').files[0] };
  if (method === 'member') {
    if (!t.to) return toast('اذكر اسم العضو الذي حوّلت له المبلغ', 'err');
    if (!t.how) return toast('اختر كيف تم التحويل', 'err');
    if (!t.date) return toast('أدخل تاريخ التحويل', 'err');
    if (!t.proof) return toast('أرفق إثبات التحويل', 'err');
  }
  const btn = $('sendBtn'); busy(btn, true, 'جارٍ الإرسال...');
  try {
    const id = crypto.randomUUID();
    const { error } = await sb.from('members').insert({
      id, full_name: $('fName').value.trim(), cin, phone: normalizePhone($('fPhone').value),
      birth_info: $('fBirth').value.trim(), address: $('fAddr').value.trim(),
      fee: s.fee, pay_method: method,
      photo_url: await upload(photoFile, 'photos'),
      receipt_url: method === 'bank' ? await upload($('receipt').files[0], 'receipts') : method === 'member' ? await upload(t.proof, 'receipts') : null,
      ...(method === 'member' ? { transfer_to: t.to, transfer_how: t.how, transfer_date: t.date, transfer_details: t.details || null } : {}),
    });
    if (error) throw error;
    $('refNo').textContent = 'TYAD-' + id.slice(0, 6).toUpperCase();
    $('formCard').classList.add('hidden'); $('done').classList.remove('hidden'); scrollTo(0, 0);
  } catch (err) { toast('خطأ: ' + err.message, 'err'); busy(btn, false); }
};
