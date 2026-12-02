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
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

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
import { CreateCompanyCommand } from '../../application/commands/create-company.command';
import { CreateCompanyHandler } from '../../application/commands/create-company.handler';
import { DeactivateCompanyCommand } from '../../application/commands/deactivate-company.command';
import { DeactivateCompanyHandler } from '../../application/commands/deactivate-company.handler';
import type { CompanyView } from '../../application/ports/company-reader';
import { GetCompanyHandler } from '../../application/queries/get-company.handler';
import { GetCompanyQuery } from '../../application/queries/get-company.query';
import { ListCompaniesHandler } from '../../application/queries/list-companies.handler';
import { ListCompaniesQuery } from '../../application/queries/list-companies.query';

class CreateCompanyBody {
  @MaxLength(120)
  @MinLength(1)
  @IsString()
  @Trim()
  name!: string;
}

class ListCompaniesParams extends PageQuery {
  @IsOptional()
  @IsBoolean()
  @ToBoolean()
  isActive?: boolean;
}

// @Roles() decides which roles reach each route. Whether a company admin may see a
// given company is a rule of the application layer, and DELETE is a soft delete.
@Controller('companies')
export class CompaniesController {
  constructor(
    @Inject(CreateCompanyHandler) private readonly createCompany: CreateCompanyHandler,
    @Inject(DeactivateCompanyHandler) private readonly deactivateCompany: DeactivateCompanyHandler,
    @Inject(ListCompaniesHandler) private readonly listCompanies: ListCompaniesHandler,
    @Inject(GetCompanyHandler) private readonly getCompany: GetCompanyHandler,
  ) {}

  @Post()
  @Roles('BUILDING_ADMIN')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateCompanyBody,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<CompanyView> {
    const companyId = await this.createCompany.execute(
      new CreateCompanyCommand({ name: body.name }),
    );

    response.setHeader('Location', `/${API_PREFIX}/companies/${companyId}`);

    return await this.getCompany.execute(new GetCompanyQuery({ actor, companyId }));
  }

  @Get()
  @Roles('BUILDING_ADMIN')
  async list(@Query() query: ListCompaniesParams): Promise<PageResponse<CompanyView>> {
    const page = await this.listCompanies.execute(
      new ListCompaniesQuery({ isActive: query.isActive, ...toPageRequest(query) }),
    );

    return toPageResponse(page);
  }

  @Get(':companyId')
  @Roles('BUILDING_ADMIN', 'COMPANY_ADMIN')
  async get(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('companyId') companyId: string,
  ): Promise<CompanyView> {
    return await this.getCompany.execute(new GetCompanyQuery({ actor, companyId }));
  }

  @Delete(':companyId')
  @Roles('BUILDING_ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @UuidParam('companyId') companyId: string,
  ): Promise<void> {
    await this.deactivateCompany.execute(new DeactivateCompanyCommand({ actor, companyId }));
  }
}
