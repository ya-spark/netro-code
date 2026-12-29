/** The name of the day of a date such as "2026-03-01". */
export function dayName(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en', {
    weekday: 'long',
    timeZone: 'UTC',
  });
}
