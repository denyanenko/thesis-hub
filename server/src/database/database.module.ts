import { Global, Module } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';
import * as relations from './relations.js';
import { AppConfigService } from '../config/app-config.service.js';
import {
  DRIZZLE,
  type DrizzleDB,
  type FullDrizzleSchema,
} from './database.constants.js';
import { DatabaseMaintenanceService } from './database-maintenance.service.js';

export { DRIZZLE, type DrizzleDB } from './database.constants.js';

const fullSchema: FullDrizzleSchema = { ...schema, ...relations };

@Global()
@Module({
  providers: [
    {
      provide: DRIZZLE,
      inject: [AppConfigService],
      useFactory: async (config: AppConfigService): Promise<DrizzleDB> => {
        const pool = new Pool({
          connectionString: config.get('DATABASE_URL'),
        });
        return drizzle(pool, { schema: fullSchema });
      },
    },
    DatabaseMaintenanceService,
  ],
  exports: [DRIZZLE],
})
export class DatabaseModule {}
