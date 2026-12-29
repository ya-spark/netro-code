/** What it costs to send something. */
export function calc(weight) {
  return weight > 10 ? 900 : 400;
}
