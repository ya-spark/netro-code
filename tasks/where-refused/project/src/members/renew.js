import { find, save } from './store.js';

/** Membership is paid by the year. */
export function renew(id, today) {
  const member = find(id);
  const from = member.paidUntil > today ? member.paidUntil : today;
  save({ ...member, paidUntil: `${Number(from.slice(0, 4)) + 1}${from.slice(4)}` });
}
