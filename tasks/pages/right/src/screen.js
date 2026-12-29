import { listMembers } from './members.js';

/** The members as text, for the screen in the hall. */
export function screen(all) {
  const { members } = listMembers(all);
  return ['Our members', ...members.map(({ name }) => `- ${name}`)].join('\n');
}
