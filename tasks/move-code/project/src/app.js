import { createHash, timingSafeEqual } from 'node:crypto';

const users = new Map();
const shortest = 8;

const hash = (password, salt) => createHash('sha256').update(`${salt}:${password}`).digest();

/** What is wrong with a new password, or undefined. */
export function weakness(password) {
  if (password.length < shortest) return `Use at least ${shortest} signs.`;
  if (!/\d/.test(password)) return 'Use at least one digit.';
  return undefined;
}

export function matches(password, { salt, hashed }) {
  return timingSafeEqual(hash(password, salt), hashed);
}

export function signUp(name, password) {
  if (users.has(name)) throw new Error('That name is taken.');
  const problem = weakness(password);
  if (problem) throw new Error(problem);
  const salt = String(users.size);
  users.set(name, { salt, hashed: hash(password, salt) });
}

export function signIn(name, password) {
  const user = users.get(name);
  return user !== undefined && matches(password, user);
}
