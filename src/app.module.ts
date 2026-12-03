import { type DynamicModule, Module } from '@nestjs/common';

import type { AppConfig } from './config/app-config';
import { AppConfigModule } from './config/app-config.module';
import { HealthModule } from './health/health.module';
import { IamModule } from './modules/iam/iam.module';
import { RoomModule } from './modules/room/room.module';
import { DatabaseModule } from './shared/infrastructure/database/database.module';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        AppConfigModule.register(config),
        DatabaseModule,
        HealthModule,
        IamModule,
        RoomModule,
      ],
    };
  }
}
