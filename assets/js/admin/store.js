import { sb } from '../supabase.js';
export const store = { members: [], board: [] };
export async function loadMembers() {
  const { data, error } = await sb.from('members').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return (store.members = data);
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
