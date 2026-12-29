import { find } from '../members/store.js';
import { isFull } from './room.js';

/** Whether the turnstile lets somebody through. */
export function mayEnter(id, today) {
  const member = find(id);
  if (!member) return { open: false, text: 'We do not know this card.' };
  if (member.paidUntil < today) return { open: false, text: 'Please see the desk.' };
  if (isFull()) return { open: false, text: 'Please wait a moment.' };
  return { open: true, text: `Hello, ${member.name}` };
}
