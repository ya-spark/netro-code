import { hash, matches, weakness } from './passwords.js';

const users = new Map();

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
