import { Controller, Get } from '@nestjs/common';

import { Public } from '../shared/infrastructure/http/public.decorator';

export interface HealthResponse {
  status: 'ok';
}

// Open to the load balancer and to monitoring, which have no access token.
@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
