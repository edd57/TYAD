import { sb } from './supabase.js';
import { $, esc, toast, upload, busy, copyText, fmtDate, normalizePhone } from './ui.js';
import { initSite } from './site.js';

const s = await initSite();
if (s.donations_enabled === false) { $('donCard').classList.add('hidden'); $('closed').classList.remove('hidden'); }
if (s.donations_note) $('donNote').textContent = s.donations_note;
$('ribOff').classList.toggle('hidden', !!s.rib_enabled);
$('ribOn').classList.toggle('hidden', !s.rib_enabled);
$('ribNum').textContent = s.rib ? `${s.rib}${s.bank ? ' — ' + s.bank : ''}` : '';
$('copyRib').onclick = () => copyText(s.rib);

document.querySelectorAll('.chip').forEach((c) => (c.onclick = () => {
  $('amount').value = c.dataset.amt;
  document.querySelectorAll('.chip').forEach((x) => x.classList.toggle('border-tyadGreen', x === c));
}));
document.querySelectorAll('input[name=nm]').forEach((r) => (r.onchange = () =>
  $('alias').classList.toggle('hidden', document.querySelector('input[name=nm]:checked').value !== 'alias')));
document.querySelectorAll('input[name=pm]').forEach((r) => (r.onchange = () =>
  $('bankBox').classList.toggle('hidden', document.querySelector('input[name=pm]:checked').value !== 'bank')));

$('donForm').onsubmit = async (e) => {
  e.preventDefault();
  const amount = Number($('amount').value);
  if (!(amount > 0)) return toast('أدخل مبلغاً صحيحاً', 'err');
  const alias = document.querySelector('input[name=nm]:checked').value === 'alias' ? $('alias').value.trim() : '';
  const method = document.querySelector('input[name=pm]:checked').value;
  if (method === 'bank' && !s.rib_enabled) return toast('التحويل البنكي غير مفعل حالياً', 'err');
  const btn = $('sendBtn'); busy(btn, true);
  try {
    const { error } = await sb.from('donations').insert({
      amount, display_name: alias || null, message: $('msg').value.trim() || null,
      donor_phone: normalizePhone($('phone').value) || null, method,
      receipt_url: method === 'bank' ? await upload($('receipt').files[0], 'receipts') : null,
    });
    if (error) throw error;
    $('donCard').classList.add('hidden'); $('thanks').classList.remove('hidden'); scrollTo(0, 0);
  } catch (err) { toast('خطأ: ' + err.message, 'err'); busy(btn, false); }
};

if (s.show_donations && s.donations_enabled !== false) {
  const { data } = await sb.from('public_donations').select('*').order('donated_at', { ascending: false }).limit(10);
  if (data?.length) {
    $('listSec').classList.remove('hidden');
    $('donList').innerHTML = data.map((d) => `
      <div class="py-2.5 flex items-center justify-between gap-3 text-sm">
      <div class="min-w-0"><b class="text-tyadDark">${esc(d.display_name || 'فاعل خير')}</b>${d.message ? `<p class="text-xs text-slate-500 truncate">${esc(d.message)}</p>` : ''}${d.details ? `<p class="text-xs text-slate-600 mt-0.5">${esc(d.details)}</p>` : ''}</div>
        <div class="text-left shrink-0">${d.kind === 'in_kind' ? `<b class="text-tyadGreen"><i class="fa-solid fa-gift"></i> ${esc(d.item)}</b>` : `<b class="text-tyadGreen">${Number(d.amount)} د.م</b>`}<p class="text-[10px] text-slate-400">${fmtDate(d.donated_at || d.created_at)}</p></div>
      </div>`).join('');
  }
}
