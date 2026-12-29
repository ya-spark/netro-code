/** Sends one letter, and tries again when the server refuses it. */
export async function sendOne(server, letter, tries = 3) {
  for (let at = 1; at <= tries; at++) {
    try {
      return await server.post(letter);
    } catch (error) {
      if (at === tries) throw error;
    }
  }
}
