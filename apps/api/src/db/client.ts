import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { env } from '../lib/env.js'
import * as schema from './schema/index.js'

// Disable prefetch as it's not supported for transactional connections
const queryClient = postgres(env.DATABASE_URL)

export const db = drizzle(queryClient, { schema })

export type DB = typeof db
