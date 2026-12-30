import type { Spent } from '../../../src/code/spent.js';

/** What the window for tokens and cost shows. */
export interface Usage {
  project: string;
  spent: Spent[];
  /** The chat that is open. */
  now?: string | undefined;
  problem?: string | undefined;
}

/** What the window asks for. "ready" is also for asking again. */
export interface UsageWish {
  type: 'ready';
}

export const times = {
  today: 'Today',
  week: 'Last 7 days',
  month: 'Last 30 days',
  all: 'All time',
  own: 'From and to',
} as const;

export interface Filter {
  time: keyof typeof times;
  /** Days such as "2026-12-30", both included, for "own". Empty is without an end. */
  from: string;
  to: string;
  /** Empty is all of them. */
  model: string;
  chat: string;
}

export interface Sum {
  requests: number;
  input: number;
  output: number;
  cost: number;
  /** How many requests have no known price. */
  unknown: number;
}

export const groups = {
  model: 'AI model',
  day: 'Day',
  chat: 'Chat',
  request: 'Request',
} as const;
export type Group = keyof typeof groups;

export interface Line extends Sum {
  id: string;
  name: string;
  /** The one of the last request. */
  model: string;
  /** When it was last used, to put the newest first. */
  at: number;
}

export interface Bar extends Sum {
  from: Date;
  name: string;
  /** For under the chart. */
  short: string;
}

export function sum(spent: Spent[]): Sum {
  const all: Sum = { requests: spent.length, input: 0, output: 0, cost: 0, unknown: 0 };
  for (const { input, output, cost } of spent) {
    all.input += input;
    all.output += output;
    if (cost === null) all.unknown++;
    else all.cost += cost;
  }
  return all;
}

const dayOf = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate());
/** Not by hours, as a day can have 23 or 25 of them. */
const later = (day: Date, days: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
const dayIn = (text: string): Date | undefined => {
  const [year, month, day] = text.split('-').map(Number);
  return year && month && day ? new Date(year, month - 1, day) : undefined;
};

/** From when, and until before when. Both are at midnight where the person is. */
export function spanOf({ time, from, to }: Filter, now: Date): { from?: Date; to?: Date } {
  const today = dayOf(now);
  if (time === 'all') return {};
  if (time === 'own') {
    let [first, last] = [dayIn(from), dayIn(to)];
    if (first && last && first > last) [first, last] = [last, first];
    return { ...(first && { from: first }), ...(last && { to: later(last, 1) }) };
  }
  const days = { today: 0, week: 6, month: 29 }[time];
  return { from: later(today, -days), to: later(today, 1) };
}

export function filtered(spent: Spent[], filter: Filter, now: Date): Spent[] {
  const { from, to } = spanOf(filter, now);
  return spent.filter(({ at, model, chatId }) => {
    const when = new Date(at);
    return (
      (!from || when >= from) &&
      (!to || when < to) &&
      (!filter.model || model === filter.model) &&
      (!filter.chat || chatId === filter.chat)
    );
  });
}

const words = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(undefined, options);
  return (at: Date) => format.format(at);
};
const dayName = words({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dayShort = words({ day: 'numeric', month: 'short' });
const monthName = words({ month: 'long', year: 'numeric' });
const monthShort = words({ month: 'short', year: '2-digit' });
const hour = words({ hour: 'numeric' });
const moment = words({ dateStyle: 'medium', timeStyle: 'short' });

/** The spent of each hour, day or month in the time that was chosen, also those without any. */
export function bars(spent: Spent[], filter: Filter, now: Date): { by: string; bars: Bar[] } {
  const span = spanOf(filter, now);
  const at = spent.map((one) => new Date(one.at));
  const first = span.from ?? (at[0] ? dayOf(at[0]) : dayOf(now));
  const open = later(dayOf(at.at(-1) ?? now), 1);
  const end = span.to ?? (open > first ? open : later(first, 1));
  const days = Math.round((end.getTime() - first.getTime()) / 86_400_000);
  const by = days <= 1 ? 'hour' : days <= 92 ? 'day' : 'month';
  const startOf = (when: Date) =>
    by === 'hour'
      ? // Not by the hour's number, as one comes twice when the clock is put back.
        new Date(Math.floor(when.getTime() / 3_600_000) * 3_600_000)
      : by === 'day'
        ? dayOf(when)
        : new Date(when.getFullYear(), when.getMonth(), 1);
  const next = (when: Date) =>
    by === 'hour'
      ? new Date(when.getTime() + 3_600_000)
      : by === 'day'
        ? later(when, 1)
        : new Date(when.getFullYear(), when.getMonth() + 1, 1);
  const parts = new Map<number, Spent[]>();
  spent.forEach((one, index) => {
    const start = startOf(at[index]!).getTime();
    const part = parts.get(start);
    if (part) part.push(one);
    else parts.set(start, [one]);
  });
  const made: Bar[] = [];
  for (let from = startOf(first); from < end; from = next(from)) {
    const names =
      by === 'hour'
        ? [`${hour(from)} to ${hour(next(from))}`, hour(from)]
        : by === 'day'
          ? [dayName(from), dayShort(from)]
          : [monthName(from), monthShort(from)];
    const own = sum(parts.get(from.getTime()) ?? []);
    made.push({ ...own, from, name: names[0]!, short: names[1]! });
  }
  return { by, bars: made };
}

/** The lines of the table. Models and chats begin with the most used, the others with the newest. */
export function lines(spent: Spent[], group: Group): Line[] {
  const parts = new Map<string, Spent[]>();
  spent.forEach((one, index) => {
    const id = {
      model: one.model,
      day: String(dayOf(new Date(one.at)).getTime()),
      chat: one.chatId,
      request: String(index),
    }[group];
    const part = parts.get(id);
    if (part) part.push(one);
    else parts.set(id, [one]);
  });
  const made = [...parts].map(([id, own]): Line => {
    const last = own.at(-1)!;
    const at = new Date(last.at);
    const name = {
      model: last.model,
      day: dayName(at),
      chat: last.chat,
      request: moment(at),
    }[group];
    return { ...sum(own), id, name, model: last.model, at: at.getTime() };
  });
  // Those of the same moment stay the newest first.
  made.reverse();
  return group === 'day' || group === 'request'
    ? made.sort((a, b) => b.at - a.at)
    : made.sort((a, b) => b.cost - a.cost || b.input + b.output - a.input - a.output);
}

export const whole = (count: number) => count.toLocaleString('en-US');

/** Such as "$1.25". One request can cost far less than a cent. */
export function money(amount: number): string {
  if (amount === 0 || amount >= 0.01)
    return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return amount < 0.0001 ? 'under $0.0001' : `$${amount.toFixed(4)}`;
}

/** The cost of several requests, some of which may have no known price. */
export function costText({ cost, unknown, requests }: Sum): string {
  if (unknown === 0) return money(cost);
  return unknown === requests ? 'Not known' : `${money(cost)} and more`;
}

/** The highest line of a chart, as a round number that is not far above the highest bar. */
export function top(highest: number): number {
  if (highest <= 0) return 1;
  const size = 10 ** Math.floor(Math.log10(highest));
  return [1, 2, 4, 6, 8, 10].map((step) => step * size).find((step) => step >= highest * 0.9999)!;
}
