import { sb } from './supabase.js';
import { $, toast, busy, normalizePhone } from './ui.js';
import { initSite } from './site.js';

await initSite();
$('ideaForm').onsubmit = async (e) => {
  e.preventDefault();
  const btn = $('sendBtn'); busy(btn, true);
  const { error } = await sb.from('ideas').insert({
    name: $('iName').value.trim() || null, phone: normalizePhone($('iPhone').value) || null, text: $('iText').value.trim(),
  });
  busy(btn, false);
  if (error) return toast(error.message, 'err');
  e.target.reset(); $('thanks').classList.remove('hidden');
};
