import { cached } from './cache.js';

/** The prices of a shop. `load` asks the database, which is slow. */
export function priceList(shop, { currency = 'USD', load }) {
  return cached(`prices-${shop}-${currency}`, async () => {
    const { items, rates } = await load(shop);
    return items.map(({ name, usd }) => ({
      name,
      price: Math.round(usd * rates[currency]),
      currency,
    }));
  });
}
