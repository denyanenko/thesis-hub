import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as relations from './relations.js';
import type * as schema from './schema.js';

export const DRIZZLE = 'DRIZZLE';

export type FullDrizzleSchema = typeof schema & typeof relations;
export type DrizzleDB = NodePgDatabase<FullDrizzleSchema>;
