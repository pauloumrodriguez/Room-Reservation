import { ApiProperty, ApiSchema } from '@nestjs/swagger';

import { USER_ROLES, type UserRole } from '../../../../shared/domain/user-role';
import type { CompanyView } from '../../application/ports/company-reader';
import type { UserProfile } from '../../application/ports/user-profile-reader';
import type { UserSummary, UserView } from '../../application/ports/user-reader';
import type { IssuedTokens } from '../../application/session-tokens';
import { COMPANY_USER_ROLES, type CompanyUserRole } from '../../domain/user';

// The responses of the IAM routes, for the OpenAPI document. Each one implements the
// view the application answers with, so the compiler catches a field that drifts.

export interface TokenPair extends IssuedTokens {
  tokenType: 'Bearer';
}

@ApiSchema({ name: 'TokenPair' })
export class TokenPairResponse implements TokenPair {
  @ApiProperty({ description: 'JWT for the Authorization header.', example: 'eyJhbGciOi...' })
  accessToken!: string;

  @ApiProperty({ enum: ['Bearer'] })
  tokenType!: 'Bearer';

  @ApiProperty({
    type: 'integer',
    description: 'Seconds until the access token expires.',
    example: 900,
  })
  expiresIn!: number;

  @ApiProperty({ description: 'Lasts 7 days and works once.', example: 'rt_01JDX3...' })
  refreshToken!: string;
}

@ApiSchema({ name: 'UserProfile' })
export class UserProfileResponse implements UserProfile {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ana Souza' })
  name!: string;

  @ApiProperty({ format: 'email', example: 'ana@acme.com' })
  email!: string;

  @ApiProperty({ enum: USER_ROLES })
  role!: UserRole;

  @ApiProperty({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description: 'null for the building admin, who belongs to no company.',
  })
  companyId!: string | null;
}

@ApiSchema({ name: 'Company' })
export class CompanyResponse implements CompanyView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Acme Inc' })
  name!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ type: 'string', format: 'date-time' })
  createdAt!: Date;
}

@ApiSchema({ name: 'User' })
export class UserResponse implements UserView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Bruno Lima' })
  name!: string;

  @ApiProperty({ format: 'email', example: 'bruno@acme.com' })
  email!: string;

  @ApiProperty({ enum: COMPANY_USER_ROLES })
  role!: CompanyUserRole;

  @ApiProperty({ format: 'uuid' })
  companyId!: string;

  @ApiProperty()
  isActive!: boolean;
}

// What an employee sees of a coworker: enough to invite them to a booking.
@ApiSchema({ name: 'UserSummary' })
export class UserSummaryResponse implements UserSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Bruno Lima' })
  name!: string;

  @ApiProperty({ format: 'email', example: 'bruno@acme.com' })
  email!: string;
}
