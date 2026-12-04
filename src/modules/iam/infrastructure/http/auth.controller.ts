import { Body, Controller, HttpCode, HttpStatus, Inject, Ip, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsEmail, IsString } from 'class-validator';

import type { AuthenticatedUser } from '../../../../shared/infrastructure/http/authenticated-user';
import { CurrentUser } from '../../../../shared/infrastructure/http/current-user.decorator';
import { ApiProblems } from '../../../../shared/infrastructure/http/openapi/api-problems.decorator';
import { Public } from '../../../../shared/infrastructure/http/public.decorator';
import { LoginCommand } from '../../application/commands/login.command';
import { LoginHandler } from '../../application/commands/login.handler';
import { LogoutCommand } from '../../application/commands/logout.command';
import { LogoutHandler } from '../../application/commands/logout.handler';
import { RefreshSessionCommand } from '../../application/commands/refresh-session.command';
import { RefreshSessionHandler } from '../../application/commands/refresh-session.handler';
import type { IssuedTokens } from '../../application/session-tokens';
import { type TokenPair, TokenPairResponse } from './iam.responses';

class LoginBody {
  @ApiProperty({ format: 'email', example: 'ana@acme.com' })
  @IsEmail()
  email!: string;

  // No length rule here: any wrong password is a 401, never a hint through a 400.
  @ApiProperty({ example: 's3cret-Passw0rd' })
  @IsString()
  password!: string;
}

class RefreshTokenBody {
  @ApiProperty({ example: 'rt_01JDX3...' })
  @IsString()
  refreshToken!: string;
}

@ApiTags('Auth')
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
  @ApiOperation({ summary: 'Log in with email and password' })
  @ApiOkResponse({ type: TokenPairResponse })
  @ApiProblems(400, 401, 429)
  async login(@Body() body: LoginBody, @Ip() ip: string): Promise<TokenPair> {
    const tokens = await this.loginHandler.execute(
      new LoginCommand({ email: body.email, password: body.password, ip }),
    );

    return toResponse(tokens);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Trade a refresh token for a new pair of tokens' })
  @ApiOkResponse({ type: TokenPairResponse })
  @ApiProblems(400, 401)
  async refresh(@Body() body: RefreshTokenBody): Promise<TokenPair> {
    const tokens = await this.refreshHandler.execute(new RefreshSessionCommand(body));

    return toResponse(tokens);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Revoke the refresh tokens of the session' })
  @ApiNoContentResponse({ description: 'The session is over.' })
  @ApiProblems(400, 401)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RefreshTokenBody,
  ): Promise<void> {
    await this.logoutHandler.execute(
      new LogoutCommand({ userId: user.id, refreshToken: body.refreshToken }),
    );
  }
}

function toResponse(tokens: IssuedTokens): TokenPair {
  return {
    accessToken: tokens.accessToken,
    tokenType: 'Bearer',
    expiresIn: tokens.expiresIn,
    refreshToken: tokens.refreshToken,
  };
}
