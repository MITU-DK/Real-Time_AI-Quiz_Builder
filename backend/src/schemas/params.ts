// Strict URL parameter parsers. parseInt("12abc") === 12 would let malformed
// IDs address real rows, so only canonical positive integers are accepted.
export const parseId = (raw: unknown): number | null => {
  if (typeof raw !== 'string' || !/^[1-9]\d{0,9}$/.test(raw)) return null;
  const id = Number(raw);
  return id <= 2147483647 ? id : null;
};

export const isPin = (raw: unknown): raw is string => typeof raw === 'string' && /^\d{6}$/.test(raw);

// Keyset pagination: a page size within bounds, and an optional "rows before this ID" cursor.
export const parsePage = (query: Record<string, unknown>, defaultLimit = 24, maxLimit = 100):
  { limit: number; cursor: number | null } | null => {
  const rawLimit = query.limit;
  const limit = rawLimit === undefined ? defaultLimit : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) return null;
  if (query.cursor === undefined) return { limit, cursor: null };
  const cursor = parseId(query.cursor);
  return cursor === null ? null : { limit, cursor };
};
