import type { PrismaClient } from '../../../generated/prisma/client';

export interface ConnectionRole {
  name: string;
  superuser: boolean;
  bypassesRls: boolean;
  ownsTheSchema: boolean;
}

export class UnsafeDatabaseRoleError extends Error {
  constructor(role: ConnectionRole, traits: readonly string[]) {
    super(
      `The API must not connect to the database as "${role.name}": this role ` +
        `${traits.join(', ')}. DATABASE_URL must sign in as app_api.`,
    );
    this.name = 'UnsafeDatabaseRoleError';
  }
}

// What lets a role step around Row-Level Security. A superuser and a role with
// BYPASSRLS skip every policy, and the tables use ENABLE without FORCE, so their owner
// skips them too.
export function unsafeTraitsOf(role: ConnectionRole): string[] {
  return [
    ...(role.superuser ? ['is a superuser'] : []),
    ...(role.bypassesRls ? ['bypasses Row-Level Security'] : []),
    ...(role.ownsTheSchema ? ['is a member of app_owner'] : []),
  ];
}

// Fails closed: with no answer about the role, the API does not start either.
export function assertSafeRole(role: ConnectionRole | undefined): void {
  if (role === undefined) {
    throw new Error('The database did not say which role the API signed in with.');
  }

  const traits = unsafeTraitsOf(role);

  if (traits.length > 0) {
    throw new UnsafeDatabaseRoleError(role, traits);
  }
}

// Asked once, before the API listens. Every transaction switches to app_user or to
// app_auth, but a transaction can switch back to the role that signed in: the isolation
// between companies is only as strong as that role is weak.
export class DatabaseRoleCheck {
  constructor(private readonly prisma: Pick<PrismaClient, '$queryRaw'>) {}

  async verify(): Promise<void> {
    const [role] = await this.prisma.$queryRaw<ConnectionRole[]>`
      SELECT r.rolname::text AS "name",
             r.rolsuper AS "superuser",
             r.rolbypassrls AS "bypassesRls",
             pg_has_role(r.oid, 'app_owner', 'MEMBER') AS "ownsTheSchema"
      FROM pg_roles r
      WHERE r.rolname = current_user`;

    assertSafeRole(role);
  }
}
