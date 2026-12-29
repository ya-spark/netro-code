import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priceList } from './src/price-list.js';

let loads = 0;
const load = async () => {
  loads++;
  return { items: [{ name: 'Tea', usd: 10 }], rates: { USD: 1, EUR: 2 } };
};
test('each currency has its own prices', async () => {
  assert.equal((await priceList('a', { currency: 'EUR', load }))[0].price, 20);
  assert.equal((await priceList('a', { load }))[0].price, 10);
  assert.equal((await priceList('a', { currency: 'EUR', load }))[0].currency, 'EUR');
});
test('and it still keeps them', async () => {
  const before = loads;
  await priceList('b', { load });
  await priceList('b', { load });
  await priceList('b', { currency: 'USD', load });
  assert.equal(loads, before + 1);
});
