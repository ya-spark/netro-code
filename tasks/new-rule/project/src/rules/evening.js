/** After 20:00 everything is a quarter cheaper. */
export function evening({ price, hour }) {
  return hour >= 20 ? Math.floor(price * 0.75) : undefined;
}
