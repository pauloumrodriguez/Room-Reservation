import { UnauthenticatedError } from '../../domain/errors/unauthenticated.error';
import type { UserProfile, UserProfileReader } from '../ports/user-profile-reader';
import type { GetCurrentUserQuery } from './get-current-user.query';

export class GetCurrentUserHandler {
  constructor(private readonly profiles: UserProfileReader) {}

  async execute(query: GetCurrentUserQuery): Promise<UserProfile> {
    const profile = await this.profiles.findById(query.data.userId);

    if (profile === undefined) {
      throw new UnauthenticatedError();
    }

    return profile;
  }
}
