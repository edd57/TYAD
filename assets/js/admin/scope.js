// Applies the selected time frame (one or several years) to every data set and computes the statistics
// shared by the dashboard and the general PDF report.
import { isExpired, isActive, expiryOf } from './store.js';
import { yearOf } from './years.js';

/** Yearly payments; falls back to the member rows when the membership_payments table is empty/unavailable. */
export function paymentList(members, payments) {
  if (payments?.length) return payments;
  return members.filter((m) => m.paid && m.paid_at).map((m) => ({ member_id: m.id, paid_at: m.paid_at, amount: Number(m.fee || 0) }));
}

export const addYear = (d) => { if (!d) return ''; const x = new Date(d + 'T12:00:00'); x.setFullYear(x.getFullYear() + 1); return x.toLocaleDateString('sv-SE'); };

/**
 * Who is relevant in the selected years, and in which state:
 *  - paid:    paid a yearly fee dated in the selected years
 *  - expired: membership lapsed (and was not renewed) during the selected years
 *  `expiredNow` is true for anyone whose membership is expired today, even if they paid in an earlier selected year
 *  - pending: approved, has not paid yet, registered in the selected years
 * Expired members are NOT counted as pending.
 *
 * A person who re-registered has several member rows with the same CIN. When one of them is active today, the
 * older (expired) rows are flagged `superseded`: callers must not list or count them as members, but their
 * payments are real money, so `amount` stays on the row and income totals keep using it.
 */
export const normCin = (c) => String(c || '').replace(/\s+/g, '').toUpperCase();

export function memberScope(members, payments, years) {
  const ys = new Set(years);
  const activeCins = new Set(members.filter((x) => x.status === 'approved' && isActive(x) && x.cin).map((x) => normCin(x.cin)));
  const byMember = new Map();
  for (const p of paymentList(members, payments)) { if (!byMember.has(p.member_id)) byMember.set(p.member_id, []); byMember.get(p.member_id).push(p); }
  const rows = [];
  for (const m of members) {
    if (m.status !== 'approved') continue;
    const mine = (byMember.get(m.id) || []).slice().sort((a, b) => (a.paid_at < b.paid_at ? 1 : -1));
    const inYear = mine.filter((p) => ys.has(yearOf(p.paid_at)));
    let status, pay = null;
    if (inYear.length) { status = 'paid'; pay = inYear[0]; }
    else if (isExpired(m) && ys.has(yearOf(expiryOf(m)))) status = 'expired';
    else if (!m.paid && ys.has(yearOf(m.join_date || m.created_at))) status = 'pending';
    else continue;
    const hasActive = !!m.cin && activeCins.has(normCin(m.cin));   // same person re-registered and is active today
    rows.push({ m, status, pay, superseded: false, expiredNow: isExpired(m), hasActive, amount: inYear.reduce((s, p) => s + Number(p.amount || 0), 0) });
  }
  return rows;
}

/** Members whose membership is valid today (one per person: re-registrations with the same CIN count once). */
export function activeMembersNow(members) {
  const seen = new Set();
  for (const m of members) if (m.status === 'approved' && isActive(m)) seen.add(normCin(m.cin) || m.id);
  return seen.size;
}

/** Expired memberships only for people with no active membership today (one count per person). */
export function countExpired(rows) {
  const seen = new Set();
  for (const r of rows) if (r.expiredNow && !r.hasActive) seen.add(normCin(r.m.cin) || r.m.id);
  return seen.size;
}

const sum = (a, f) => a.reduce((s, x) => s + Number(f(x) || 0), 0);

/** snap = { members, payments, donations, expenses, activities, ideas } (all rows, unfiltered). */
export function computeScope(snap, years) {
  const ys = new Set(years);
  const inY = (d) => ys.has(yearOf(d));
  const allRows = memberScope(snap.members, snap.payments, years);
  const memberRows = allRows.filter((r) => !r.superseded);   // people shown / counted
  const donations = snap.donations.filter((r) => inY(r.donated_at));
  const expenses = snap.expenses.filter((r) => inY(r.spent_at));
  const activities = snap.activities.filter((a) => inY(a.activity_date || a.created_at));
  const ideas = snap.ideas.filter((i) => inY(i.created_at));
  const requests = snap.members.filter((m) => m.status === 'pending' && inY(m.created_at));

  const money = donations.filter((r) => r.status === 'confirmed' && r.kind === 'money');
  const memberIncome = sum(allRows, (r) => r.amount);       // money received, including superseded old records
  const donationsIncome = sum(money, (r) => r.amount);
  const totalExpenses = sum(expenses, (r) => r.amount);

  // everything the association holds today: all income ever received minus all expenses ever paid, whatever the selected years
  const approvedIds = new Set(snap.members.filter((m) => m.status === 'approved').map((m) => m.id));
  const allIncome = sum(paymentList(snap.members, snap.payments).filter((p) => approvedIds.has(p.member_id)), (p) => p.amount)
    + sum(snap.donations.filter((r) => r.status === 'confirmed' && r.kind === 'money'), (r) => r.amount);   // all-time income
  const allExpenses = sum(snap.expenses, (r) => r.amount);                                                   // all-time expenses
  const treasury = allIncome - allExpenses;
  const count = (s) => memberRows.filter((r) => r.status === s).length;
  const d = {
    totalMembers: memberRows.length,
    paidCount: count('paid'),
    expiredCount: countExpired(memberRows),
    unpaidCount: count('pending'),
    pendingReqCount: requests.length,
    memberIncome,
    donationsIncome,
    confirmedInKindCount: donations.filter((r) => r.status === 'confirmed' && r.kind === 'in_kind').length,
    pendingDonCount: donations.filter((r) => r.status === 'pending').length,
    totalExpenses,
    totalIncome: memberIncome + donationsIncome,
    netBalance: memberIncome + donationsIncome - totalExpenses,
    allIncome, allExpenses,                                 // all-time totals (dashboard hero)
    treasury,                                               // all-time balance
    otherYearsBalance: treasury - (memberIncome + donationsIncome - totalExpenses),   // what sits outside the selected years
    activeNow: activeMembersNow(snap.members),
    activitiesCount: activities.length,
    ideasCount: ideas.length,
    unreadIdeas: ideas.filter((i) => !i.is_read).length,
  };
  return { years, memberRows, donations, expenses, activities, ideas, requests, d };
}
