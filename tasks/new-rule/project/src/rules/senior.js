/** From 65 years, 2 euros less, but never under 0. */
export function senior({ price, age }) {
  return age >= 65 ? Math.max(0, price - 200) : undefined;
}
