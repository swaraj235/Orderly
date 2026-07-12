import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  boolean,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { restaurantTables } from './tables.js'
import { staffUsers } from './auth.js'

// ── Enums ─────────────────────────────────────────────────────────────────────

export const sessionStateEnum = pgEnum('session_state', [
  'OPEN',
  'ACTIVE',
  'BILL_REQUESTED',
  'CLOSED',
  'CANCELLED',
])

// ── TableSession ──────────────────────────────────────────────────────────────
// Partial unique index: at most one non-terminal session per table
// Enforced at migration level: UNIQUE (table_id) WHERE state IN ('OPEN','ACTIVE','BILL_REQUESTED')

export const tableSessions = pgTable(
  'table_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tableId: uuid('table_id')
      .notNull()
      .references(() => restaurantTables.id, { onDelete: 'restrict' }),
    state: sessionStateEnum('state').notNull().default('OPEN'),
    // QR_PLUS_SESSION_CODE: bcrypt hash of the 4-6 char session code
    sessionJoinSecretHash: varchar('session_join_secret_hash', { length: 255 }),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    forceCloseReason: varchar('force_close_reason', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Note: the partial unique index below must be created manually in the migration file,
  // as Drizzle Kit does not yet generate partial unique indexes automatically.
  // SQL to add: CREATE UNIQUE INDEX session_active_per_table_idx
  //   ON table_sessions (table_id)
  //   WHERE state IN ('OPEN', 'ACTIVE', 'BILL_REQUESTED');
)

// ── GuestDevice ───────────────────────────────────────────────────────────────

export const guestDevices = pgTable('guest_devices', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => tableSessions.id, { onDelete: 'cascade' }),
  displayName: varchar('display_name', { length: 100 }),
  isRevoked: boolean('is_revoked').notNull().default(false),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
})

export type TableSession = typeof tableSessions.$inferSelect
export type NewTableSession = typeof tableSessions.$inferInsert
export type GuestDevice = typeof guestDevices.$inferSelect
export type NewGuestDevice = typeof guestDevices.$inferInsert
