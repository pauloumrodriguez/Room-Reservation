import type { ServerResponse } from 'node:http';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

import { API_PREFIX } from '../../../../configure-app';
import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import { ApiPageResponse } from '../../../../shared/infrastructure/http/openapi/api-page-response.decorator';
import { ApiProblems } from '../../../../shared/infrastructure/http/openapi/api-problems.decorator';
import { LOCATION_HEADER } from '../../../../shared/infrastructure/http/openapi/response-headers';
import {
  PageQuery,
  type PageResponse,
  toPageRequest,
  toPageResponse,
} from '../../../../shared/infrastructure/http/page-query';
import { Roles } from '../../../../shared/infrastructure/http/roles.decorator';
import { ToBoolean, Trim } from '../../../../shared/infrastructure/http/transforms';
import { UuidParam } from '../../../../shared/infrastructure/http/uuid-param.decorator';
import { CreateUserCommand } from '../../application/commands/create-user.command';
import { CreateUserHandler } from '../../application/commands/create-user.handler';
import { DeactivateUserCommand } from '../../application/commands/deactivate-user.command';
import { DeactivateUserHandler } from '../../application/commands/deactivate-user.handler';
import type { UserSummary, UserView } from '../../application/ports/user-reader';
import { GetUserHandler } from '../../application/queries/get-user.handler';
import { GetUserQuery } from '../../application/queries/get-user.query';
import { ListCompanyUsersHandler } from '../../application/queries/list-company-users.handler';
import { ListCompanyUsersQuery } from '../../application/queries/list-company-users.query';
import { COMPANY_USER_ROLES, type CompanyUserRole } from '../../domain/user';
import { UserResponse, UserSummaryResponse } from './iam.responses';

class CreateUserBody {
  @ApiProperty({ minLength: 1, maxLength: 120, example: 'Bruno Lima' })
  @MaxLength(120)
  @MinLength(1)
  @IsString()
  @Trim()
  name!: string;

  @ApiProperty({ format: 'email', maxLength: 254, example: 'bruno@acme.com' })
  @MaxLength(254)
  @IsEmail()
  email!: string;

  // The ceiling keeps someone from making the server hash a huge text on purpose.
  @ApiProperty({ minLength: 12, maxLength: 128, example: 'Initial-Passw0rd' })
  @MaxLength(128)
  @MinLength(12)
  @IsString()
  password!: string;

  // BUILDING_ADMIN is never created through the API, only by the seed.
  @ApiProperty({ enum: COMPANY_USER_ROLES })
  @IsIn(COMPANY_USER_ROLES)
  role!: CompanyUserRole;
}

class ListCompanyUsersParams extends PageQuery {
  @ApiPropertyOptional({ description: 'Without it, active and deactivated users.' })
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 100,
    description: 'Part of the name or of the email, ignoring case.',
  })
  @IsOptional()
  @MaxLength(100)
  @MinLength(1)
  @IsString()
  search?: string;
}

@ApiTags('Users')
@ApiBearerAuth('bearer')
@Controller('companies/:companyId/users')
export class CompanyUsersController {
  constructor(
    @Inject(CreateUserHandler) private readonly createUser: CreateUserHandler,
    @Inject(DeactivateUserHandler) private readonly deactivateUser: DeactivateUserHandler,
    @Inject(ListCompanyUsersHandler) private readonly listUsers: ListCompanyUsersHandler,
    @Inject(GetUserHandler) private readonly getUser: GetUserHandler,
  ) {}

  @Post()
  @Roles('BUILDING_ADMIN', 'COMPANY_ADMIN')
  @ApiOperation({ summary: 'Create a user of a company; a company admin only creates employees' })
  @ApiCreatedResponse({ type: UserResponse, headers: LOCATION_HEADER })
  @ApiProblems(400, 401, 403, 404, 409)
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('companyId') companyId: string,
    @Body() body: CreateUserBody,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<UserView> {
    const userId = await this.createUser.execute(
      new CreateUserCommand({
        actor,
        companyId,
        name: body.name,
        email: body.email,
        password: body.password,
        role: body.role,
      }),
    );

    response.setHeader('Location', `/${API_PREFIX}/companies/${companyId}/users/${userId}`);

    return await this.getUser.execute(new GetUserQuery({ actor, companyId, userId }));
  }

  // Every role: employees need their coworkers to invite them to bookings.
  @Get()
  @ApiOperation({
    summary: 'List the users of a company; an employee sees only id, name and email',
  })
  @ApiPageResponse(UserResponse, UserSummaryResponse)
  @ApiProblems(400, 401, 404)
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('companyId') companyId: string,
    @Query() query: ListCompanyUsersParams,
  ): Promise<PageResponse<UserView | UserSummary>> {
    const page = await this.listUsers.execute(
      new ListCompanyUsersQuery({
        actor,
        companyId,
        isActive: query.isActive,
        search: query.search,
        ...toPageRequest(query),
      }),
    );

    return toPageResponse<UserView | UserSummary>(page);
  }

  @Delete(':userId')
  @Roles('BUILDING_ADMIN', 'COMPANY_ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deactivate a user and cancel the future bookings they organize' })
  @ApiNoContentResponse({ description: 'The user is deactivated, or already was.' })
  @ApiProblems(400, 401, 403, 404, 422)
  async deactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('companyId') companyId: string,
    @UuidParam('userId') userId: string,
  ): Promise<void> {
    await this.deactivateUser.execute(new DeactivateUserCommand({ actor, companyId, userId }));
  }
}
