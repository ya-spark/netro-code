export function print(totals, { sort }) {
  const rows = Object.entries(totals);
  if (sort) rows.sort(([, a], [, b]) => b - a);
  console.log('What you spent');
  for (const [kind, amount] of rows) console.log(`${kind.padEnd(10)}${amount.toFixed(2)}`);
}
