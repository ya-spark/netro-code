import { expect, test } from 'vitest';
import type { Spent } from '../../../src/code/spent.js';
import { bars, costText, type Filter, filtered, lines, money, sum, top } from './usage.js';

const now = new Date(2026, 11, 30, 15, 30);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const spent: Spent[] = [
  { at: at(1), model: 'a/big', chatId: '1', chat: 'One', input: 100, output: 10, cost: 2 },
  { at: at(24), model: 'a/big', chatId: '1', chat: 'One', input: 100, output: 10, cost: 1 },
  { at: at(30, 0), model: 'b/new', chatId: '2', chat: 'Two', input: 5, output: 5, cost: null },
  { at: at(30, 9), model: 'c/small', chatId: '2', chat: 'Two', input: 50, output: 1, cost: 0.002 },
];
const all: Filter = { time: 'all', from: '', to: '', model: '', chat: '' };
const count = (more: Partial<Filter>) => filtered(spent, { ...all, ...more }, now).length;

test('filters by time, AI model and chat, and by all of them together', () => {
  expect(count({})).toBe(4);
  expect(count({ time: 'today' })).toBe(2);
  expect(count({ time: 'week' })).toBe(3);
  expect(count({ time: 'month' })).toBe(4);
  expect(count({ time: 'own', from: '2026-12-01', to: '2026-12-24' })).toBe(2);
  expect(count({ time: 'own', from: '2026-12-24', to: '2026-12-01' })).toBe(2);
  expect(count({ time: 'own', from: '2026-12-25' })).toBe(2);
  expect(count({ model: 'a/big' })).toBe(2);
  expect(count({ time: 'today', chat: '2', model: 'c/small' })).toBe(1);
});

test('has a bar for each hour, day or month, also for those without any', () => {
  const of = (more: Partial<Filter>) => {
    const filter = { ...all, ...more };
    return bars(filtered(spent, filter, now), filter, now);
  };
  const today = of({ time: 'today' });
  expect([today.by, today.bars.length]).toEqual(['hour', 24]);
  expect(today.bars.flatMap(({ requests }, hour) => (requests ? [hour] : []))).toEqual([0, 9]);
  const week = of({ time: 'week' });
  expect([week.by, week.bars.map(({ requests }) => requests)]).toEqual([
    'day',
    [1, 0, 0, 0, 0, 0, 2],
  ]);
  expect(of({}).bars).toHaveLength(30);
  const year = of({ time: 'own', from: '2026-01-01', to: '2026-12-31' });
  expect([year.by, year.bars.length, year.bars[11]!.requests]).toEqual(['month', 12, 4]);
  expect(of({ time: 'own', from: '2027-02-01' }).bars.length).toBeGreaterThan(0);
});

test('has a line for each model, day, chat or request', () => {
  expect(lines(spent, 'model').map(({ name }) => name)).toEqual(['a/big', 'c/small', 'b/new']);
  expect(lines(spent, 'chat').map(({ name, cost }) => [name, cost])).toEqual([
    ['One', 3],
    ['Two', 0.002],
  ]);
  expect(lines(spent, 'day').map(({ requests }) => requests)).toEqual([2, 1, 1]);
  expect(lines(spent, 'request').map(({ input }) => input)).toEqual([50, 5, 100, 100]);
});

test('says when a price is not known, and does not show a small cost as nothing', () => {
  expect(costText(sum(spent))).toBe('$3.00 and more');
  expect(costText(sum(spent.slice(2, 3)))).toBe('Not known');
  expect([0, 0.002, 0.00001, 1234.5].map(money)).toEqual([
    ...['$0.00', '$0.0020', 'under $0.0001', '$1,234.50'],
  ]);
  expect([0, 0.03, 7, 10, 450].map(top)).toEqual([1, 0.04, 8, 10, 600]);
});
