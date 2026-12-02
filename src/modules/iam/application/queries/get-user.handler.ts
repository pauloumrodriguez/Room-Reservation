import { UserNotFoundError } from '../../domain/errors/user-not-found.error';
import { assertCanReachCompany } from '../company-reach';
import type { UserReader, UserView } from '../ports/user-reader';
import type { GetUserQuery } from './get-user.query';

// Answers the body of POST /companies/{companyId}/users, after the command created the user.
export class GetUserHandler {
  constructor(private readonly users: UserReader) {}

  async execute(query: GetUserQuery): Promise<UserView> {
    const { actor, companyId, userId } = query.data;

    assertCanReachCompany(actor, companyId);

    const user = await this.users.findById(companyId, userId);

    if (user === undefined) {
      throw new UserNotFoundError();
    }

    return user;
  }
}
