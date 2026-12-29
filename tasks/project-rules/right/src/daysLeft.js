/** How many days are left until a date such as "2026-03-01". */
export function daysLeft(date, today) {
  return Math.max(0, (Date.parse(date) - Date.parse(today)) / 86_400_000);
}
