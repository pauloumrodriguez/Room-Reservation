import { UnauthenticatedError } from '../../domain/errors/unauthenticated.error';
import type { UserProfile, UserProfileReader } from '../ports/user-profile-reader';
import { GetCurrentUserHandler } from './get-current-user.handler';
import { GetCurrentUserQuery } from './get-current-user.query';

const ANA: UserProfile = {
  id: 'user-ana',
  name: 'Ana Souza',
  email: 'ana@acme.com',
  role: 'EMPLOYEE',
  companyId: 'company-acme',
};

const profiles: UserProfileReader = {
  findById: (userId) => Promise.resolve(userId === ANA.id ? ANA : undefined),
};

describe('GetCurrentUserHandler', () => {
  const handler = new GetCurrentUserHandler(profiles);

  it('answers the profile of the caller', async () => {
    await expect(handler.execute(new GetCurrentUserQuery({ userId: ANA.id }))).resolves.toEqual(
      ANA,
    );
  });

  it('treats a token of a user it cannot find as no authentication at all', async () => {
    await expect(
      handler.execute(new GetCurrentUserQuery({ userId: 'user-gone' })),
    ).rejects.toBeInstanceOf(UnauthenticatedError);
  });
});
