/** Under 12 years, half the price. */
export function child({ price, age }) {
  return age < 12 ? Math.floor(price / 2) : undefined;
}
