import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiSchema, ApiTags } from '@nestjs/swagger';

import { Public } from '../shared/infrastructure/http/public.decorator';

export interface HealthStatus {
  status: 'ok';
}

@ApiSchema({ name: 'Health' })
class HealthResponse implements HealthStatus {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

// Open to the load balancer and to monitoring, which have no access token.
@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: 'Tell whether the API is up' })
  @ApiOkResponse({ type: HealthResponse })
  check(): HealthStatus {
    return { status: 'ok' };
  }
}
