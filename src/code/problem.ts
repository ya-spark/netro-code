import { toFailure } from '@netro-runtime/contracts';

/** Something that went wrong, in words for the person. Anything else is a fault of ours. */
export class Problem extends Error {
  override name = 'Problem';
}

/** What to tell the person when something went wrong. */
export function messageOf(error: unknown): string {
  if (error instanceof Problem) return error.message;
  const { message } = toFailure(error);
  // A mistake in this program. What it says may help whoever looks for it.
  const own = error instanceof Error && error.message !== message ? ` (${error.message})` : '';
  return `${message}${own}`;
}
