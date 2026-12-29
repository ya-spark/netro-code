/** What all lines of an invoice cost. */
export function invoiceTotal(lines) {
  return lines.reduce((sum, { price, count }) => sum + price * count, 0);
}

export const isFree = (lines) => invoiceTotal(lines) === 0;
