import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { encodeCursor } from './cursor';
import { PageQuery, toPageRequest, toPageResponse } from './page-query';

const LAST_ID = '01938a7e-5c2b-7d4e-9f10-2a3b4c5d6e7f';

function parse(plain: Record<string, unknown>): { query: PageQuery; failed: string[] } {
  const query = plainToInstance(PageQuery, plain);
  const failed = validateSync(query).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}:${constraint}`),
  );

  return { query, failed };
}

describe('PageQuery', () => {
  it('asks for the first 20 items when the query string says nothing', () => {
    const { query, failed } = parse({});

    expect(failed).toEqual([]);
    expect(toPageRequest(query)).toEqual({ limit: 20 });
  });

  it('reads the limit from the query string', () => {
    const { query, failed } = parse({ limit: '100' });

    expect(failed).toEqual([]);
    expect(toPageRequest(query)).toEqual({ limit: 100 });
  });

  it.each(['0', '101', '1.5', 'ten', ''])('refuses the limit %p', (limit) => {
    expect(parse({ limit }).failed).not.toEqual([]);
  });

  it('continues after the id inside the cursor', () => {
    const { query, failed } = parse({ cursor: encodeCursor(LAST_ID), limit: '5' });

    expect(failed).toEqual([]);
    expect(toPageRequest(query)).toEqual({ limit: 5, afterId: LAST_ID });
  });

  it('refuses a cursor that the API did not write', () => {
    expect(parse({ cursor: 'made-up' }).failed).toEqual(['cursor:isCursor']);
    expect(parse({ cursor: LAST_ID }).failed).toEqual(['cursor:isCursor']);
  });
});

describe('toPageResponse', () => {
  it('answers the items and the cursor of the next page', () => {
    expect(toPageResponse({ items: [{ id: LAST_ID }], nextAfterId: LAST_ID })).toEqual({
      data: [{ id: LAST_ID }],
      nextCursor: encodeCursor(LAST_ID),
    });
  });

  it('answers a null cursor on the last page', () => {
    expect(toPageResponse({ items: [], nextAfterId: null })).toEqual({
      data: [],
      nextCursor: null,
    });
  });
});
