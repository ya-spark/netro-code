import { createHash, timingSafeEqual } from 'node:crypto';

const shortest = 8;

export const hash = (password, salt) =>
  createHash('sha256').update(`${salt}:${password}`).digest();

/** What is wrong with a new password, or undefined. */
export function weakness(password) {
  if (password.length < shortest) return `Use at least ${shortest} signs.`;
  if (!/\d/.test(password)) return 'Use at least one digit.';
  return undefined;
}

export function matches(password, { salt, hashed }) {
  return timingSafeEqual(hash(password, salt), hashed);
}
