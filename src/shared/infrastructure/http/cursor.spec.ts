import { decodeCursor, encodeCursor } from './cursor';

const ID = '01938a7e-5c2b-7d4e-9f10-2a3b4c5d6e7f';

describe('cursor', () => {
  it('turns an id into an opaque base64url text and back', () => {
    const cursor = encodeCursor(ID);

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cursor).not.toContain(ID);
    expect(decodeCursor(cursor)).toBe(ID);
  });

  it('refuses a text that is not base64url', () => {
    expect(decodeCursor('not a cursor!')).toBeUndefined();
    expect(decodeCursor(`${encodeCursor(ID)}=`)).toBeUndefined();
    expect(decodeCursor('')).toBeUndefined();
  });

  it('refuses base64url that does not hold an id', () => {
    expect(decodeCursor(Buffer.from('hello').toString('base64url'))).toBeUndefined();
    expect(decodeCursor(Buffer.from(ID.toUpperCase()).toString('base64url'))).toBeUndefined();
    expect(decodeCursor(Buffer.from(`${ID} `).toString('base64url'))).toBeUndefined();
  });
});
