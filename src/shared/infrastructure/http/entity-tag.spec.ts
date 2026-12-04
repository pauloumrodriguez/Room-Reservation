import { entityTagOf, expectedVersionFrom } from './entity-tag';
import { IfMatchRequiredError } from './if-match-required.error';

describe('entityTagOf', () => {
  it('writes the version as a strong entity tag', () => {
    expect(entityTagOf(3)).toBe('"3"');
  });
});

describe('expectedVersionFrom', () => {
  it('reads the version out of the If-Match header', () => {
    expect(expectedVersionFrom('"3"')).toBe(3);
  });

  it('requires the header', () => {
    expect(() => expectedVersionFrom(undefined)).toThrow(IfMatchRequiredError);
  });

  it.each(['W/"3"', '*', '"3", "4"', '3', '"0"', '"03"', '"abc"', ''])(
    'reads %p as a version no resource has',
    (header) => {
      expect(expectedVersionFrom(header)).toBe(0);
    },
  );
});
