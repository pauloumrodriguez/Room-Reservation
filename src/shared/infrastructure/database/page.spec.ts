import { afterIdCondition, toPage } from './page';

const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('toPage', () => {
  it('keeps the requested number of rows and continues after the last one kept', () => {
    // The query asks for one row more than the limit, only to know if there is a next page.
    expect(toPage(rows, 2)).toEqual({ items: [{ id: 'a' }, { id: 'b' }], nextAfterId: 'b' });
  });

  it('ends the listing when no extra row came back', () => {
    expect(toPage(rows, 3)).toEqual({ items: rows, nextAfterId: null });
  });

  it('ends the listing on an empty page', () => {
    expect(toPage([], 20)).toEqual({ items: [], nextAfterId: null });
  });
});

describe('afterIdCondition', () => {
  it('starts after the given id', () => {
    expect(afterIdCondition('b')).toEqual({ id: { gt: 'b' } });
  });

  it('starts at the beginning without one', () => {
    expect(afterIdCondition(undefined)).toEqual({});
  });
});
