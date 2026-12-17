import { sb } from './supabase.js';
import { $, loadSettings, applyBrand, busy, normalizePhone } from './ui.js';

loadSettings().then(applyBrand);
const { data: { session } } = await sb.auth.getSession();
if (session) location.replace('/admin');

$('eye').onclick = () => {
  const show = $('pw').type === 'password';
  $('pw').type = show ? 'text' : 'password';
  $('eye').innerHTML = `<i class="fa-solid ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
  $('eye').setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
};
if (new URLSearchParams(location.search).get('reason') === 'denied') {
  $('err').textContent = 'هذا الحساب غير مفعّل أو لا يملك ملف تعريف.'; $('err').classList.remove('hidden');
}
$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const btn = $('loginBtn'); busy(btn, true, 'جارٍ الدخول...');
  let id = $('email').value.trim();
  if (!id.includes('@')) id = `${normalizePhone(id)}@members.tyad.local`;
  const { error } = await sb.auth.signInWithPassword({ email: id, password: $('pw').value });
  if (error) {
    busy(btn, false);
    $('err').textContent = 'الهاتف/البريد أو كلمة المرور غير صحيحة.'; $('err').classList.remove('hidden');
    return;
  }
  location.replace('/admin');
};
