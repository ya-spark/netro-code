/** The columns of one line of a CSV file. */
export function columns(line) {
  const found = [''];
  let quoted = false;
  for (let at = 0; at < line.length; at++) {
    const sign = line[at];
    if (sign === '"' && quoted && line[at + 1] === '"') {
      found[found.length - 1] += '"';
      at++;
    } else if (sign === '"') quoted = !quoted;
    else if (sign === ',' && !quoted) found.push('');
    else found[found.length - 1] += sign;
  }
  return found;
}
