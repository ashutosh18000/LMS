/**
 * Safely extracts an array from any data source.
 * 1. If data is already an Array, returns it.
 * 2. If data is an object with an `items` array (e.g. PaginatedResult), returns `data.items`.
 * 3. If data is an object with a `rows` array (e.g. BalanceSummaryReport), returns `data.rows`.
 * 4. Otherwise, logs `console.error` in dev mode (when data is non-null/non-undefined) and returns `fallback`.
 */
export function safeArray<T = any>(
  data: unknown,
  contextName?: string,
  fallback: T[] = [],
): T[] {
  if (Array.isArray(data)) {
    return data as T[];
  }

  if (data && typeof data === 'object') {
    if (Array.isArray((data as any).items)) {
      return (data as any).items as T[];
    }
    if (Array.isArray((data as any).rows)) {
      return (data as any).rows as T[];
    }
  }

  if (data !== undefined && data !== null) {
    if (import.meta.env?.DEV) {
      console.error(
        `[safeArray] Unexpected response shape${
          contextName ? ` for "${contextName}"` : ''
        }. Expected Array or { items: [] } / { rows: [] }, received:`,
        data,
      );
    }
  }

  return fallback;
}

/**
 * Checks whether a non-null/non-undefined response has an unexpected shape
 * (i.e. lacks an expected array or expectedKey array).
 */
export function hasUnexpectedShape(
  data: unknown,
  expectedKey?: string,
  contextName?: string,
): boolean {
  if (data === undefined || data === null) {
    return false;
  }

  if (expectedKey) {
    const valid =
      typeof data === 'object' &&
      !Array.isArray(data) &&
      Array.isArray((data as any)[expectedKey]);
    if (!valid && import.meta.env?.DEV) {
      console.error(
        `[hasUnexpectedShape] Unexpected response shape${
          contextName ? ` for "${contextName}"` : ''
        }. Expected object with "${expectedKey}" array, received:`,
        data,
      );
    }
    return !valid;
  }

  const valid =
    Array.isArray(data) ||
    (typeof data === 'object' &&
      (Array.isArray((data as any).items) || Array.isArray((data as any).rows)));
  return !valid;
}

export function toArray<T = any>(val: unknown, fallback: T[] = []): T[] {
  return Array.isArray(val) ? val : fallback;
}

/**
 * Safely coerces an API string value, returning `fallback` when null/undefined/empty.
 */
export function safeString(val: unknown, fallback = '?'): string {
  if (typeof val === 'string') {
    return val.length > 0 ? val : fallback;
  }
  if (val === null || val === undefined) {
    return fallback;
  }
  return String(val) || fallback;
}

/**
 * Safely extracts uppercase initials (e.g. for avatars) without throwing on null/undefined.
 */
export function safeInitials(val: unknown, count = 2, fallback = '?'): string {
  const str = safeString(val, fallback).trim();
  if (!str) return fallback;
  return str.slice(0, count).toUpperCase();
}
