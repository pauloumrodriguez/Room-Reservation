import {
  assertSafeRole,
  type ConnectionRole,
  UnsafeDatabaseRoleError,
  unsafeTraitsOf,
} from './database-role-check';

const APP_API: ConnectionRole = {
  name: 'app_api',
  superuser: false,
  bypassesRls: false,
  ownsTheSchema: false,
};

describe('unsafeTraitsOf', () => {
  it('finds nothing wrong with a role that has no power of its own', () => {
    expect(unsafeTraitsOf(APP_API)).toEqual([]);
  });

  it.each<[Partial<ConnectionRole>, string]>([
    [{ superuser: true }, 'is a superuser'],
    [{ bypassesRls: true }, 'bypasses Row-Level Security'],
    [{ ownsTheSchema: true }, 'is a member of app_owner'],
  ])('refuses a role that %j', (trait, reason) => {
    expect(unsafeTraitsOf({ ...APP_API, ...trait })).toEqual([reason]);
  });

  it('names every reason at once', () => {
    expect(
      unsafeTraitsOf({ name: 'postgres', superuser: true, bypassesRls: true, ownsTheSchema: true }),
    ).toEqual(['is a superuser', 'bypasses Row-Level Security', 'is a member of app_owner']);
  });
});

describe('assertSafeRole', () => {
  it('lets through a role that has no power of its own', () => {
    expect(() => {
      assertSafeRole(APP_API);
    }).not.toThrow();
  });

  it('refuses an unsafe role, naming it and every reason', () => {
    const owner: ConnectionRole = {
      name: 'neondb_owner',
      superuser: false,
      bypassesRls: true,
      ownsTheSchema: true,
    };

    expect(() => {
      assertSafeRole(owner);
    }).toThrow(UnsafeDatabaseRoleError);
    expect(() => {
      assertSafeRole(owner);
    }).toThrow(
      'The API must not connect to the database as "neondb_owner": this role bypasses ' +
        'Row-Level Security, is a member of app_owner. DATABASE_URL must sign in as app_api.',
    );
  });

  it('refuses to go on when the database names no role', () => {
    expect(() => {
      assertSafeRole(undefined);
    }).toThrow('The database did not say which role the API signed in with.');
  });
});
