const kept = new Map();

/** Gives what was made before for this key, or makes it and keeps it. */
export async function cached(key, make) {
  if (!kept.has(key)) kept.set(key, await make());
  return kept.get(key);
}
