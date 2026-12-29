import { sendOne } from './send.js';

/** Sends every letter. Gives back the ids of those that could not be sent. */
export async function sendAll(server, letters) {
  const failed = [];
  for (const letter of letters) {
    try {
      await sendOne(server, letter);
    } catch {
      failed.push(letter.id);
    }
  }
  return failed;
}
