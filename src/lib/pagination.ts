import type { Paginated } from '@prolinker/shared';

/** Inclusive row range for PostgREST `.range(from, to)`. */
export function toRange(page: number, pageSize: number): { from: number; to: number } {
  const from = (page - 1) * pageSize;
  return { from, to: from + pageSize - 1 };
}

export function paginated<T>(
  items: T[],
  total: number,
  page: number,
  pageSize: number,
): Paginated<T> {
  return { items, total, page, pageSize };
}

/**
 * Make a user-supplied term safe inside a PostgREST `or=(…ilike…)` filter:
 * strip characters with syntactic meaning there (`,()` and wildcards).
 * Input is already restricted by `searchTermSchema`; this is defence in depth.
 */
export function toIlikeTerm(term: string): string {
  return term.replace(/[,()*%\\:"']/g, ' ').trim();
}
