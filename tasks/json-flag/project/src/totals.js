/** What was spent on each kind. */
export function totals(text) {
  const found = {};
  for (const line of text.split('\n')) {
    const [kind, amount] = line.trim().split(/\s+/);
    if (kind) found[kind] = (found[kind] ?? 0) + Number(amount);
  }
  return found;
}
