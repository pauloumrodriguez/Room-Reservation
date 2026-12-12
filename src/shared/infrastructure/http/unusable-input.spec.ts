import { MAX_INPUT_DEPTH, unusableInputIn } from './unusable-input.middleware';

// A value nested that many levels: nested(1) is [], nested(2) is [[]].
const nested = (levels: number): unknown => JSON.parse('['.repeat(levels) + ']'.repeat(levels));

describe('unusableInputIn', () => {
  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a number', 42],
    ['a text', 'Weekly sync'],
    ['a text with a line break and a tab', 'first\n\tsecond'],
    ['a flat object', { title: 'Weekly sync', capacity: 8, active: true }],
    ['a list inside an object', { guestIds: ['a', 'b'] }],
  ])('finds nothing wrong in %s', (_case, value) => {
    expect(unusableInputIn(value)).toBeUndefined();
  });

  it('takes a value nested as deep as the limit', () => {
    expect(unusableInputIn(nested(MAX_INPUT_DEPTH))).toBeUndefined();
  });

  it('refuses a value nested one level past the limit', () => {
    expect(unusableInputIn(nested(MAX_INPUT_DEPTH + 1))).toBe('NESTED_TOO_DEEP');
  });

  it('refuses objects nested past the limit as it refuses lists', () => {
    const value = JSON.parse(
      '{"a":'.repeat(MAX_INPUT_DEPTH + 1) + '1' + '}'.repeat(MAX_INPUT_DEPTH + 1),
    ) as unknown;

    expect(unusableInputIn(value)).toBe('NESTED_TOO_DEEP');
  });

  it('follows a value nested thousands of levels without running out of stack', () => {
    expect(unusableInputIn(nested(30_000))).toBe('NESTED_TOO_DEEP');
  });

  it.each([
    ['a text', 'Acme\u0000Corp'],
    ['a field of an object', { name: 'Acme\u0000Corp' }],
    ['an item of a list', { guestIds: ['a', '\u0000'] }],
    ['the name of a field', { 'na\u0000me': 'Acme' }],
  ])('refuses the character U+0000 in %s', (_case, value) => {
    expect(unusableInputIn(value)).toBe('NUL_CHARACTER');
  });
});
