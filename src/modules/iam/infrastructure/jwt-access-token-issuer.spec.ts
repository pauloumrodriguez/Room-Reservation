import { JwtService } from '@nestjs/jwt';

import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  type AccessTokenPayload,
  JwtAccessTokenIssuer,
} from './jwt-access-token-issuer';

const SECRET = 'a-test-secret-that-is-long-enough-for-hs256';

interface DecodedToken extends AccessTokenPayload {
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

describe('JwtAccessTokenIssuer', () => {
  const jwt = new JwtService({ secret: SECRET });
  const issuer = new JwtAccessTokenIssuer(jwt);

  it('signs the user id, role and company of the contract', async () => {
    const token = await issuer.issue({
      userId: 'user-ana',
      companyId: 'company-acme',
      role: 'EMPLOYEE',
    });

    await expect(jwt.verifyAsync<DecodedToken>(token)).resolves.toMatchObject({
      sub: 'user-ana',
      role: 'EMPLOYEE',
      companyId: 'company-acme',
    });
  });

  it('keeps companyId as null for the BUILDING_ADMIN', async () => {
    const token = await issuer.issue({
      userId: 'user-admin',
      companyId: null,
      role: 'BUILDING_ADMIN',
    });

    await expect(jwt.verifyAsync<DecodedToken>(token)).resolves.toMatchObject({ companyId: null });
  });

  it('says that this API issued the token, and that the token is for this API', async () => {
    const token = await issuer.issue({
      userId: 'user-ana',
      companyId: 'company-acme',
      role: 'EMPLOYEE',
    });

    await expect(jwt.verifyAsync<DecodedToken>(token)).resolves.toMatchObject({
      iss: ACCESS_TOKEN_ISSUER,
      aud: ACCESS_TOKEN_AUDIENCE,
    });
    expect(ACCESS_TOKEN_ISSUER).toBe('room-reservation-api');
    expect(ACCESS_TOKEN_AUDIENCE).toBe('room-reservation-api');
  });

  it('issues tokens that last 15 minutes, and says so', async () => {
    const token = await issuer.issue({
      userId: 'user-ana',
      companyId: 'company-acme',
      role: 'EMPLOYEE',
    });
    const { iat, exp } = await jwt.verifyAsync<DecodedToken>(token);

    expect(exp - iat).toBe(15 * 60);
    expect(issuer.lifetimeInSeconds).toBe(15 * 60);
  });

  it('signs with HS256, so a token signed with another secret is refused', async () => {
    const token = await issuer.issue({
      userId: 'user-ana',
      companyId: 'company-acme',
      role: 'EMPLOYEE',
    });
    const [header = ''] = token.split('.');

    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toMatchObject({ alg: 'HS256' });
    await expect(
      new JwtService({ secret: 'another-secret-entirely-also-long-enough' }).verifyAsync(token),
    ).rejects.toThrow('invalid signature');
  });
});
