import type { PrismaClient } from '../../src/generated/prisma/client';

// How many sessions of the test database are waiting for a lock held by another one.
export async function sessionsWaitingForALock(prisma: PrismaClient): Promise<number> {
  const rows = await prisma.$queryRaw<{ waiting: number }[]>`
    SELECT count(*)::integer AS "waiting"
    FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'`;

  return rows[0]?.waiting ?? 0;
}

export async function waitUntil(condition: () => boolean | Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await condition()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  throw new Error('The condition never became true.');
}

// A promise the test resolves when it wants a transaction it holds open to go on.
export function gate(): { open: () => void; opened: Promise<void> } {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { open, opened };
}
