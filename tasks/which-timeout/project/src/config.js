const base = { timeout: 30_000, retries: 2 };

export const config = {
  search: base,
  upload: { ...base, timeout: 90_000 },
  download: { ...base, timeout: 1.5 * base.timeout },
};
