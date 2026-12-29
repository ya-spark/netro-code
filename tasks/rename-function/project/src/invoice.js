/** What all lines of an invoice cost. */
export function calc(lines) {
  return lines.reduce((sum, { price, count }) => sum + price * count, 0);
}

export const isFree = (lines) => calc(lines) === 0;
