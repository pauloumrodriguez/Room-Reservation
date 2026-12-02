import type { Page } from '../../application/pagination';

// Listings ask the database for limit + 1 rows: the extra row only says whether
// there is a next page, and is never returned.
export function toPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const items = rows.slice(0, limit);
  const hasMore = rows.length > limit;

  return { items, nextAfterId: hasMore ? (items.at(-1)?.id ?? null) : null };
}

// Ids are UUID v7, so "after this id" is "created after this row".
export function afterIdCondition(afterId: string | undefined): { id?: { gt: string } } {
  return afterId === undefined ? {} : { id: { gt: afterId } };
}
