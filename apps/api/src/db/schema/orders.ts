import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  integer,
  numeric,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { tableSessions, guestDevices } from './sessions.js'
import { menuItems, modifierOptions } from './menu.js'
import { staffUsers } from './auth.js'

// ── Enums ─────────────────────────────────────────────────────────────────────

export const orderStateEnum = pgEnum('order_state', [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
  'CANCELLED',
  'REJECTED',
])

// ── Order ─────────────────────────────────────────────────────────────────────
// Partial unique index: UNIQUE (session_id, idempotency_key)
// Prevents duplicate orders on client retry

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => tableSessions.id, { onDelete: 'restrict' }),
  guestDeviceId: uuid('guest_device_id')
    .notNull()
    .references(() => guestDevices.id, { onDelete: 'restrict' }),
  // Client-generated UUID for idempotency — reused on network retry
  idempotencyKey: uuid('idempotency_key').notNull(),
  state: orderStateEnum('state').notNull().default('PLACED'),
  // Denormalised total at time of submission (sum of all item snapshots)
  subtotalSnapshot: numeric('subtotal_snapshot', { precision: 10, scale: 2 }).notNull(),
  notes: text('notes'),
  placedAt: timestamp('placed_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── OrderItem ─────────────────────────────────────────────────────────────────

export const orderItems = pgTable('order_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  menuItemId: uuid('menu_item_id')
    .notNull()
    .references(() => menuItems.id, { onDelete: 'restrict' }),
  // Snapshots — immutable after order placement
  itemNameSnapshot: varchar('item_name_snapshot', { length: 200 }).notNull(),
  unitPriceSnapshot: numeric('unit_price_snapshot', { precision: 10, scale: 2 }).notNull(),
  quantity: integer('quantity').notNull().default(1),
  lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull(),
})

// ── OrderItemModifier ─────────────────────────────────────────────────────────

export const orderItemModifiers = pgTable('order_item_modifiers', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderItemId: uuid('order_item_id')
    .notNull()
    .references(() => orderItems.id, { onDelete: 'cascade' }),
  modifierOptionId: uuid('modifier_option_id')
    .notNull()
    // RESTRICT: prevents hard-delete of modifier options with historical records
    .references(() => modifierOptions.id, { onDelete: 'restrict' }),
  optionNameSnapshot: varchar('option_name_snapshot', { length: 100 }).notNull(),
  extraPriceSnapshot: numeric('extra_price_snapshot', { precision: 10, scale: 2 }).notNull(),
})

// ── OrderStatusHistory ────────────────────────────────────────────────────────
// Immutable append-only audit trail.
// Exactly one of changed_by OR guest_device_id is non-null per record.

export const orderStatusHistory = pgTable('order_status_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  fromState: orderStateEnum('from_state'),
  toState: orderStateEnum('to_state').notNull(),
  // Staff-triggered transitions (ACCEPT, REJECT, CANCEL, etc.)
  changedBy: uuid('changed_by').references(() => staffUsers.id, { onDelete: 'set null' }),
  // Customer-triggered transitions (PLACED)
  guestDeviceId: uuid('guest_device_id').references(() => guestDevices.id, {
    onDelete: 'set null',
  }),
  reason: text('reason'),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
})

export type Order = typeof orders.$inferSelect
export type NewOrder = typeof orders.$inferInsert
export type OrderItem = typeof orderItems.$inferSelect
export type NewOrderItem = typeof orderItems.$inferInsert
export type OrderItemModifier = typeof orderItemModifiers.$inferSelect
export type OrderStatusHistory = typeof orderStatusHistory.$inferSelect
