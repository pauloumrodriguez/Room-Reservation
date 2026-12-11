import { JwtService } from '@nestjs/jwt';

import { readAccessToken } from './jwt-access-token-reader';

const SECRET = 'a-test-secret-that-is-long-enough-for-hs256';
const ANA = { sub: 'user-ana', role: 'EMPLOYEE', companyId: 'company-acme' };

describe('readAccessToken', () => {
  const jwt = new JwtService({ secret: SECRET, verifyOptions: { algorithms: ['HS256'] } });

  const bearer = async (claims: object, service = jwt): Promise<string> =>
    `Bearer ${await service.signAsync(claims, { expiresIn: 900 })}`;

  it('answers who a valid token says is calling', async () => {
    await expect(readAccessToken(jwt, await bearer(ANA))).resolves.toEqual({
      id: 'user-ana',
      role: 'EMPLOYEE',
      companyId: 'company-acme',
    });
  });

  it('answers the BUILDING_ADMIN, who has no company', async () => {
    const admin = { sub: 'user-admin', role: 'BUILDING_ADMIN', companyId: null };

    await expect(readAccessToken(jwt, await bearer(admin))).resolves.toEqual({
      id: 'user-admin',
      role: 'BUILDING_ADMIN',
      companyId: null,
    });
  });

  it('reads the scheme in any case', async () => {
    const header = (await bearer(ANA)).replace('Bearer', 'bearer');

    await expect(readAccessToken(jwt, header)).resolves.toMatchObject({ id: 'user-ana' });
  });

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['a scheme that is not Bearer', 'Basic YW5hOnNlY3JldA=='],
    ['Bearer with no token', 'Bearer '],
    ['a token that is not a JWT', 'Bearer not-a-token'],
  ])('answers nobody for %s', async (_case, header) => {
    await expect(readAccessToken(jwt, header)).resolves.toBeUndefined();
  });

  it('answers nobody for a token signed with another secret', async () => {
    const forged = await bearer(ANA, new JwtService({ secret: 'someone-else-secret-long-enough' }));

    await expect(readAccessToken(jwt, forged)).resolves.toBeUndefined();
  });

  it('answers nobody for an expired token', async () => {
    const expired = `Bearer ${await jwt.signAsync({ ...ANA, exp: Math.floor(Date.now() / 1000) - 60 })}`;

    await expect(readAccessToken(jwt, expired)).resolves.toBeUndefined();
  });

  it.each([
    ['no user', { role: 'EMPLOYEE', companyId: 'company-acme' }],
    ['a role the API does not have', { ...ANA, role: 'SUPERUSER' }],
    ['an employee without a company', { ...ANA, companyId: null }],
    ['a BUILDING_ADMIN with a company', { ...ANA, role: 'BUILDING_ADMIN' }],
  ])('answers nobody for a signed token with %s', async (_case, claims) => {
    await expect(readAccessToken(jwt, await bearer(claims))).resolves.toBeUndefined();
  });
});
