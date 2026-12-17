// Edge Function: president and site_admin can create / delete accounts or reset passwords.
// Deploy: Supabase Dashboard > Edge Functions > Deploy new function > name "manage-users" > paste this file.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const ROLES = [
  'president',
  'vice_president',
  'treasurer',
  'vice_treasurer',
  'secretary',
  'vice_secretary',
  'advisor',
  'viewer',
  'site_admin',
];
const MANAGER_ROLES = ['president', 'site_admin'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: 'غير مصرح' }, 401);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: me } = await admin.from('profiles').select('role,active,full_name,email').eq('id', user.id).single();
    if (!me || !MANAGER_ROLES.includes(me.role) || !me.active) {
      return json({ error: 'هذه العملية خاصة بالرئيس أو مدير الموقع' }, 403);
    }

    const b = await req.json();
    const log = (action: string, summary: string, changes: unknown = {}) =>
      admin.from('audit_log').insert({
        user_id: user.id,
        user_name: me.full_name || me.email,
        action,
        entity: 'profiles',
        summary,
        changes,
      });

    if (String(b.action).startsWith('member_')) {
      const { data: m } = await admin.from('members').select('id,full_name,phone,status').eq('id', b.member_id).single();
      if (!m) return json({ error: 'المنخرط غير موجود' }, 404);
      const { data: acc } = await admin.from('profiles').select('id,email,active').eq('member_id', m.id).maybeSingle();
      const phone = String(m.phone ?? '');
      const email = `${phone}@members.tyad.local`;
      const password = Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('');
      if (b.action === 'member_status') return json({ account: acc && { login: acc.email.split('@')[0], active: acc.active } });
      if (b.action === 'member_create' || b.action === 'member_reset') {
        if (!/^0\d{9}$/.test(phone)) return json({ error: 'رقم الهاتف غير صالح' }, 400);
        if (m.status !== 'approved') return json({ error: 'المنخرط غير مقبول بعد' }, 400);
        if (b.action === 'member_create') {
          if (acc) return json({ error: 'الحساب موجود' }, 400);
          const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
          if (error) return json({ error: 'تعذر الإنشاء (ربما الرقم مستعمل لحساب آخر): ' + error.message }, 400);
          const { error: e2 } = await admin.from('profiles').upsert({ id: data.user.id, email, full_name: m.full_name, role: 'member', permissions: [], active: true, member_id: m.id });
          if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
        } else {
          if (!acc) return json({ error: 'لا يوجد حساب' }, 400);
          const { error } = await admin.auth.admin.updateUserById(acc.id, { email, password, email_confirm: true });
          if (error) return json({ error: error.message }, 400);
          await admin.from('profiles').update({ email }).eq('id', acc.id);
        }
        await log(b.action.toUpperCase(), m.full_name);
        return json({ login: phone, password });
      }
      if (!acc) return json({ error: 'لا يوجد حساب' }, 400);
      if (b.action === 'member_toggle') await admin.from('profiles').update({ active: !acc.active }).eq('id', acc.id);
      else if (b.action === 'member_delete') await admin.auth.admin.deleteUser(acc.id);
      else return json({ error: 'action غير معروف' }, 400);
      await log(b.action.toUpperCase(), m.full_name);
      return json({ ok: true });
    }

    if (b.action === 'create') {
      if (!b.email || !b.password || b.password.length < 8) {
        return json({ error: 'البريد مطلوب وكلمة المرور 8 أحرف على الأقل' }, 400);
      }
      if (!ROLES.includes(b.role)) return json({ error: 'دور غير صالح' }, 400);
      const { data, error } = await admin.auth.admin.createUser({
        email: b.email,
        password: b.password,
        email_confirm: true,
        user_metadata: { full_name: b.full_name },
      });
      if (error) return json({ error: error.message }, 400);
      await admin.from('profiles').upsert({
        id: data.user.id,
        email: b.email,
        full_name: b.full_name ?? '',
        role: b.role,
        permissions: b.permissions ?? [],
        active: true,
      });
      await log('CREATE_ACCOUNT', b.full_name || b.email, { role: b.role, permissions: b.permissions });
      return json({ ok: true });
    }

    if (b.action === 'password') {
      if (!b.password || b.password.length < 8) {
        return json({ error: 'كلمة المرور 8 أحرف على الأقل' }, 400);
      }
      const { error } = await admin.auth.admin.updateUserById(b.user_id, { password: b.password });
      if (error) return json({ error: error.message }, 400);
      await log('RESET_PASSWORD', b.label ?? b.user_id);
      return json({ ok: true });
    }

    if (b.action === 'delete') {
      if (b.user_id === user.id) return json({ error: 'لا يمكنك حذف حسابك' }, 400);
      const { error } = await admin.auth.admin.deleteUser(b.user_id);
      if (error) return json({ error: error.message }, 400);
      await log('DELETE_ACCOUNT', b.label ?? b.user_id);
      return json({ ok: true });
    }

    return json({ error: 'action غير معروف' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 400);
  }
});
