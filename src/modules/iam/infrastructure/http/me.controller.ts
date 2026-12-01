import { Controller, Get, Inject } from '@nestjs/common';

import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import type { UserProfile } from '../../application/ports/user-profile-reader';
import { GetCurrentUserHandler } from '../../application/queries/get-current-user.handler';
import { GetCurrentUserQuery } from '../../application/queries/get-current-user.query';

@Controller('me')
export class MeController {
  constructor(
    @Inject(GetCurrentUserHandler) private readonly getCurrentUser: GetCurrentUserHandler,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserProfile> {
    return this.getCurrentUser.execute(new GetCurrentUserQuery({ userId: user.id }));
  }
}
