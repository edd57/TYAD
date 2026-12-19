// Edge Function: sends a Web Push notification to the staff who should handle a new request / idea / donation.
// Called by the database trigger notify_staff() (see supabase/13_push.sql).
// Secrets (Edge Functions > Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com), PUSH_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!,
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

// which permission lets a staff member see each kind of event (president and site_admin always get everything)
const NEEDS: Record<string, string[]> = {
  members: ['requests.approve', 'payments.mark'],
  donations: ['donations.manage'],
  ideas: ['community.manage'],
};

const short = (s: unknown, n = 80) => String(s ?? '').trim().slice(0, n);

function message(table: string, r: Record<string, any>) {
  if (table === 'members') return { title: 'طلب انخراط جديد', body: short(r.full_name), url: '/admin#members', tag: 'members' };
  if (table === 'donations') {
    const who = short(r.display_name || r.donor_name || 'متبرع');
    const what = r.kind === 'in_kind' ? short(r.item || 'تبرع عيني') : `${Number(r.amount || 0)} د.م`;
    return { title: 'تبرع جديد', body: `${who} — ${what}`, url: '/admin#donations', tag: 'donations' };
  }
  return { title: 'فكرة جديدة في الصندوق', body: short(r.text) || short(r.name), url: '/admin#community', tag: 'ideas' };
}

Deno.serve(async (req) => {
  if (req.headers.get('x-push-secret') !== Deno.env.get('PUSH_SECRET')) return new Response('forbidden', { status: 403 });
  try {
    const { table, record } = await req.json();
    const needs = NEEDS[table];
    if (!needs) return new Response('ignored');

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: staff } = await db.from('profiles').select('id, role, permissions').eq('active', true).neq('role', 'member');
    const ids = (staff || [])
      .filter((p) => ['president', 'site_admin'].includes(p.role) || (p.permissions || []).some((x: string) => needs.includes(x)))
      .map((p) => p.id);
    if (!ids.length) return new Response('no recipients');

    const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth_key').in('user_id', ids);
    const payload = JSON.stringify(message(table, record));
    let sent = 0;
    await Promise.all((subs || []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, payload, { TTL: 60 * 60 * 24 });
        sent++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_subscriptions').delete().eq('id', s.id);   // device unsubscribed
        else console.error('push failed', e?.statusCode, e?.body);
      }
    }));
    return new Response(JSON.stringify({ sent, devices: subs?.length || 0 }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error(e);
    return new Response('error', { status: 500 });
  }
});
