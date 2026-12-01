import { Body, Controller, HttpCode, HttpStatus, Inject, Ip, Post } from '@nestjs/common';
import { IsEmail, IsString } from 'class-validator';

import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import { Public } from '../../../../shared/infrastructure/http/public.decorator';
import { LoginCommand } from '../../application/commands/login.command';
import { LoginHandler } from '../../application/commands/login.handler';
import { LogoutCommand } from '../../application/commands/logout.command';
import { LogoutHandler } from '../../application/commands/logout.handler';
import { RefreshSessionCommand } from '../../application/commands/refresh-session.command';
import { RefreshSessionHandler } from '../../application/commands/refresh-session.handler';
import type { IssuedTokens } from '../../application/session-tokens';

class LoginBody {
  @IsEmail()
  email!: string;

  // No length rule here: any wrong password is a 401, never a hint through a 400.
  @IsString()
  password!: string;
}

class RefreshTokenBody {
  @IsString()
  refreshToken!: string;
}

export interface TokenPairResponse extends IssuedTokens {
  tokenType: 'Bearer';
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(LoginHandler) private readonly loginHandler: LoginHandler,
    @Inject(RefreshSessionHandler) private readonly refreshHandler: RefreshSessionHandler,
    @Inject(LogoutHandler) private readonly logoutHandler: LogoutHandler,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: LoginBody, @Ip() ip: string): Promise<TokenPairResponse> {
    const tokens = await this.loginHandler.execute(
      new LoginCommand({ email: body.email, password: body.password, ip }),
    );

    return toResponse(tokens);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() body: RefreshTokenBody): Promise<TokenPairResponse> {
    const tokens = await this.refreshHandler.execute(new RefreshSessionCommand(body));

    return toResponse(tokens);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RefreshTokenBody,
  ): Promise<void> {
    await this.logoutHandler.execute(
      new LogoutCommand({ userId: user.id, refreshToken: body.refreshToken }),
    );
  }
}

function toResponse(tokens: IssuedTokens): TokenPairResponse {
  return {
    accessToken: tokens.accessToken,
    tokenType: 'Bearer',
    expiresIn: tokens.expiresIn,
    refreshToken: tokens.refreshToken,
  };
}
