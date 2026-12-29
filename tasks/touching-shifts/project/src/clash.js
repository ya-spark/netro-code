/** Whether two shifts of one person are at the same time. Times are minutes since midnight. */
export function clash(a, b) {
  return a.start <= b.end && b.start <= a.end;
}

/** Every pair of shifts that cannot both be worked. */
export function clashes(shifts) {
  const found = [];
  for (let i = 0; i < shifts.length; i++) {
    for (let j = i + 1; j < shifts.length; j++) {
      if (shifts[i].person === shifts[j].person && clash(shifts[i], shifts[j])) {
        found.push([shifts[i], shifts[j]]);
      }
    }
  }
  return found;
}
