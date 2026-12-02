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
import type { CompanyUserRole } from '../../domain/user';

// BUILDING_ADMIN is never created through the API, only by the seed.
const COMPANY_USER_ROLES: readonly CompanyUserRole[] = ['COMPANY_ADMIN', 'EMPLOYEE'];

class CreateUserBody {
  @MaxLength(120)
  @MinLength(1)
  @IsString()
  @Trim()
  name!: string;

  @MaxLength(254)
  @IsEmail()
  email!: string;

  // The ceiling keeps someone from making the server hash a huge text on purpose.
  @MaxLength(128)
  @MinLength(12)
  @IsString()
  password!: string;

  @IsIn(COMPANY_USER_ROLES)
  role!: CompanyUserRole;
}

class ListCompanyUsersParams extends PageQuery {
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  isActive?: boolean;

  @IsOptional()
  @MaxLength(100)
  @MinLength(1)
  @IsString()
  search?: string;
}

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
  async deactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('companyId') companyId: string,
    @UuidParam('userId') userId: string,
  ): Promise<void> {
    await this.deactivateUser.execute(new DeactivateUserCommand({ actor, companyId, userId }));
  }
}
