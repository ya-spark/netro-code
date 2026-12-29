/** What is wrong with an order, or undefined. */
export function wrongWith(order) {
  if (!order.item) return 'It has no item.';
  if (!Number.isInteger(order.qty) || order.qty < 1) return 'It has no quantity.';
  return undefined;
}
