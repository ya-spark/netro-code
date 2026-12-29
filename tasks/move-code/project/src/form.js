import { signUp, weakness } from './app.js';

/** What the form says after somebody pressed the button. */
export function submit(name, password) {
  const problem = weakness(password);
  if (problem) return problem;
  signUp(name, password);
  return `Welcome, ${name}`;
}
