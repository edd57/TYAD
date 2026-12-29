// Web Push for staff: bell button in the admin header (subscribe / unsubscribe this device).
import { sb } from '../supabase.js';
import { VAPID_PUBLIC_KEY } from '../config.js';
import { toast } from '../ui.js';
import { icon } from './icons.js';

const b64ToBytes = (s) => {
  const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const bytesToB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const save = (sub) => {
  const j = sub.toJSON();
  return sb.rpc('save_push_sub', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
};

export async function mountPush(btn, onPush) {
  if (!btn || !VAPID_PUBLIC_KEY) return;                      // not configured yet: keep the button hidden
  const mobileBtn = document.getElementById('pushBtnMobile');
  btn.classList.remove('hidden');
  mobileBtn?.classList.remove('hidden');
  const paint = (on) => {
    const label = on ? 'الإشعارات مفعلة' : 'تفعيل الإشعارات';
    const ico = icon(on ? 'bell' : 'bell-off', 'w-4 h-4');
    btn.innerHTML = `<span class="sideBtn-icon ${on ? '!bg-green-50 !text-tyadGreen' : ''}">${ico}</span><span class="sideBtn-label truncate">${label}</span>`;
    btn.classList.toggle('!text-tyadGreen', on);
    if (mobileBtn) {
      mobileBtn.innerHTML = `<span class="glass-sheet-icon ${on ? '!bg-green-500/15 !text-tyadGreen' : ''}">${ico}</span><span class="text-xs font-extrabold text-right flex-1">${label}</span>`;
    }
  };
  paint(false);

  // iPhone/iPad only allow push for a site added to the home screen
  if (isIOS && !standalone) {
    btn.onclick = () => alert('لتفعيل الإشعارات على الآيفون:\n١) افتح الموقع في Safari\n٢) اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»\n٣) افتح لوحة الإدارة من الأيقونة الجديدة واضغط هذا الزر');
    return;
  }
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    btn.onclick = () => toast('هذا المتصفح لا يدعم الإشعارات', 'err');
    return;
  }

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'push') onPush?.();
    if (e.data?.type === 'open' && e.data.hash) { location.hash = e.data.hash; location.reload(); }
  });

  let sub = await reg.pushManager.getSubscription();
  if (sub && Notification.permission === 'granted') { paint(true); Promise.resolve(save(sub)).then(({ error }) => { if (error) console.error(error); }).catch(console.error); }   // keep the row tied to whoever is signed in now

  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe(); sub = null;
        await sb.rpc('remove_push_sub', { p_endpoint: endpoint });
        paint(false); toast('تم إيقاف الإشعارات على هذا الجهاز');
      } else {
        if (Notification.permission === 'denied') { toast('الإشعارات محظورة: فعّلها من إعدادات المتصفح للموقع', 'err'); return; }
        if ((await Notification.requestPermission()) !== 'granted') { toast('لم يتم السماح بالإشعارات', 'err'); return; }
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
        const { error } = await save(sub);
        if (error) throw error;
        paint(true); toast('تم تفعيل الإشعارات على هذا الجهاز');
      }
    } catch (e) { console.error(e); toast(e.message || 'تعذر تفعيل الإشعارات', 'err'); }
    finally { btn.disabled = false; }
  };
}
