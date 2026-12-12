import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import { ApiProblems } from '../../../../shared/infrastructure/http/openapi/api-problems.decorator';
import type { UserProfile } from '../../application/ports/user-profile-reader';
import { GetCurrentUserHandler } from '../../application/queries/get-current-user.handler';
import { GetCurrentUserQuery } from '../../application/queries/get-current-user.query';
import { UserProfileResponse } from './iam.responses';

@ApiTags('Me')
@ApiBearerAuth('bearer')
@Controller('me')
export class MeController {
  constructor(
    @Inject(GetCurrentUserHandler) private readonly getCurrentUser: GetCurrentUserHandler,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Read the user of the access token' })
  @ApiOkResponse({ type: UserProfileResponse })
  @ApiProblems(400, 401)
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserProfile> {
    return this.getCurrentUser.execute(new GetCurrentUserQuery({ userId: user.id }));
  }
}
