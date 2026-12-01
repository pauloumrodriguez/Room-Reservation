import type { UserRole } from '../../../../shared/domain/user-role';

export interface AccessTokenClaims {
  userId: string;
  companyId: string | null;
  role: UserRole;
}

export interface AccessTokenIssuer {
  // How long the tokens it issues last; the client receives it as expiresIn.
  readonly lifetimeInSeconds: number;
  issue(claims: AccessTokenClaims): Promise<string>;
}
