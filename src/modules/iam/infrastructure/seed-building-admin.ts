import type { IdGenerator } from '../../../shared/application/id-generator';
import type { TenantContext } from '../../../shared/infrastructure/database/tenant-context';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { PasswordHasher } from '../application/ports/password-hasher';

export interface BuildingAdminInput {
  name: string;
  email: string;
  password: string;
}

export interface SeedDependencies {
  database: TenantDatabase;
  context: TenantContext;
  passwords: PasswordHasher;
  ids: IdGenerator;
}

export type SeedResult = 'created' | 'already-exists';

// Creates the first BUILDING_ADMIN, the account the API cannot create by itself.
// It writes as a BUILDING_ADMIN through TenantDatabase, in a unit of work as any
// command does, so the insert still goes through RLS, and it is safe to run again:
// an existing email changes nothing.
export async function seedBuildingAdmin(
  admin: BuildingAdminInput,
  { database, context, passwords, ids }: SeedDependencies,
): Promise<SeedResult> {
  // No caller to check: the operator runs this script, before any account exists.
  const tenant = { userId: null, companyId: null, role: 'BUILDING_ADMIN' as const };

  return await context.run(tenant, () =>
    database.run(() =>
      database.transaction(async (tx) => {
        const existing = await tx.user.findFirst({
          where: { email: { equals: admin.email, mode: 'insensitive' } },
          select: { id: true },
        });

        if (existing !== null) {
          return 'already-exists';
        }

        await tx.user.create({
          data: {
            id: ids.generate(),
            companyId: null,
            name: admin.name,
            email: admin.email,
            passwordHash: await passwords.hash(admin.password),
            role: 'BUILDING_ADMIN',
          },
          // The password hash is not readable here, and Prisma would read the whole row back.
          select: { id: true },
        });

        return 'created';
      }),
    ),
  );
}
