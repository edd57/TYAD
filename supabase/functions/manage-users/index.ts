// Edge Function: only the president can create / delete accounts or reset passwords.
// Deploy: Supabase Dashboard > Edge Functions > Deploy new function > name "manage-users" > paste this file.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const ROLES = ['president','vice_president','treasurer','vice_treasurer','secretary','vice_secretary','advisor','viewer'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: 'غير مصرح' }, 401);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: me } = await admin.from('profiles').select('role,active,full_name,email').eq('id', user.id).single();
    if (!me || me.role !== 'president' || !me.active) return json({ error: 'هذه العملية خاصة بالرئيس' }, 403);

    const b = await req.json();
    const log = (action: string, summary: string, changes: unknown = {}) =>
      admin.from('audit_log').insert({ user_id: user.id, user_name: me.full_name || me.email, action, entity: 'profiles', summary, changes });

    if (b.action === 'create') {
      if (!b.email || !b.password || b.password.length < 8) return json({ error: 'البريد مطلوب وكلمة المرور 8 أحرف على الأقل' }, 400);
      if (!ROLES.includes(b.role)) return json({ error: 'دور غير صالح' }, 400);
      const { data, error } = await admin.auth.admin.createUser({ email: b.email, password: b.password, email_confirm: true, user_metadata: { full_name: b.full_name } });
      if (error) return json({ error: error.message }, 400);
      await admin.from('profiles').upsert({ id: data.user.id, email: b.email, full_name: b.full_name ?? '', role: b.role, permissions: b.permissions ?? [], active: true });
      await log('CREATE_ACCOUNT', b.full_name || b.email, { role: b.role, permissions: b.permissions });
      return json({ ok: true });
    }
    if (b.action === 'password') {
      if (!b.password || b.password.length < 8) return json({ error: 'كلمة المرور 8 أحرف على الأقل' }, 400);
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
  } catch (e) { return json({ error: String((e as Error).message ?? e) }, 400); }
});
