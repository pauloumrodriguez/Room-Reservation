const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The cursor of the contract is the id to continue after, written in base64url.
// Clients treat it as opaque, so what goes inside can change without breaking them.
export function encodeCursor(afterId: string): string {
  return Buffer.from(afterId, 'utf8').toString('base64url');
}

// Returns the id inside a cursor this API wrote, or undefined for anything else.
// Node decodes base64url leniently, so the text must also encode back to itself.
export function decodeCursor(cursor: string): string | undefined {
  const afterId = Buffer.from(cursor, 'base64url').toString('utf8');

  return UUID.test(afterId) && encodeCursor(afterId) === cursor ? afterId : undefined;
}
