import { sb } from '../supabase.js';
export const store = { members: [], board: [], payments: [] };
export async function loadMembers() {
  const { data, error } = await sb.from('members').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return (store.members = data);
}
// one row per yearly membership payment (empty if the renewals migration was not run or the user may not see it)
export async function loadPayments() {
  const { data } = await sb.from('membership_payments').select('member_id, paid_at, expires_at, amount');
  return (store.payments = data || []);
}
export async function loadBoard() {
  const { data } = await sb.from('board_members').select('*');
  store.board = data || [];
}
export const approved = () => store.members.filter((m) => m.status === 'approved');
export const pending = () => store.members.filter((m) => m.status === 'pending');
export const treasurerName = () => store.board.find((b) => b.board_position === 'أمين المال')?.full_name || '';
// the number exists only once the member has paid (assigned by the database, in order of payment)
export const code = (m) => (m.member_no ? 'TYAD-' + String(m.member_no).padStart(4, '0') : '—');

const plusOneYear = (iso) => { const d = new Date(iso + 'T12:00:00'); d.setFullYear(d.getFullYear() + 1); return d.toLocaleDateString('sv-SE'); };
// the stored expiry date (members.expires_at, autofilled as paid_at + 1 year); falls back to the computed one
// for rows saved before the 11_member_expiry.sql migration was run
export const expiryOf = (m) => { if (!m.paid_at) return ''; return m.expires_at || plusOneYear(m.paid_at); };
export const isExpired = (m) => !!(m.paid && m.paid_at && expiryOf(m) <= new Date().toLocaleDateString('sv-SE'));
export const isActive = (m) => !!m.paid && !isExpired(m);
