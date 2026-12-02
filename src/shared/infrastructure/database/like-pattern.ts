// Prisma's contains filter becomes a LIKE without escaping, so a search for "%"
// would match everything. Escaped, the user's text only matches itself.
export function escapeLike(text: string): string {
  return text.replaceAll(/[\\%_]/g, '\\$&');
}
