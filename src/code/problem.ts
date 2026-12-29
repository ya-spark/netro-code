/** Something that went wrong, in words for the person. Anything else is a fault of ours. */
export class Problem extends Error {
  override name = 'Problem';
}
