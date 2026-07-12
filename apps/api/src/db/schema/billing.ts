import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  numeric,
  text,
  timestamp,
} from 'drizzle-orm/pg-core'
import { tableSessions, guestDevices } from './sessions.js'
import { staffUsers } from './auth.js'

// ── Enums ─────────────────────────────────────────────────────────────────────

export const serviceRequestTypeEnum = pgEnum('service_request_type', ['ASSISTANCE', 'BILL'])

export const serviceRequestStateEnum = pgEnum('service_request_state', [
  'PENDING',
  'ACKNOWLEDGED',
  'RESOLVED',
])

export const billStateEnum = pgEnum('bill_state', ['GENERATED', 'PAID', 'VOIDED'])

export const paymentStateEnum = pgEnum('payment_state', ['CREATED', 'CAPTURED', 'VOIDED'])

export const paymentProviderEnum = pgEnum('payment_provider', ['MANUAL'])

// ── ServiceRequest ────────────────────────────────────────────────────────────
// BILL-type requests auto-RESOLVE during POST /bills/{id}/mark-paid transaction.
// ASSISTANCE-type requests follow PENDING → ACKNOWLEDGED → RESOLVED lifecycle.

export const serviceRequests = pgTable('service_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => tableSessions.id, { onDelete: 'cascade' }),
  requestedBy: uuid('requested_by').references(() => guestDevices.id, { onDelete: 'set null' }),
  type: serviceRequestTypeEnum('type').notNull(),
  state: serviceRequestStateEnum('state').notNull().default('PENDING'),
  acknowledgedBy: uuid('acknowledged_by').references(() => staffUsers.id, {
    onDelete: 'set null',
  }),
  resolvedBy: uuid('resolved_by').references(() => staffUsers.id, { onDelete: 'set null' }),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── Bill ──────────────────────────────────────────────────────────────────────
// Partial unique index: UNIQUE (session_id) WHERE state != 'VOIDED'
// Ensures at most one active (non-voided) bill per session.

export const bills = pgTable(
  'bills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => tableSessions.id, { onDelete: 'restrict' }),
    subtotal: numeric('subtotal', { precision: 10, scale: 2 }).notNull(),
    taxRate: numeric('tax_rate', { length: 10 } as never).notNull(),
    taxAmount: numeric('tax_amount', { precision: 10, scale: 2 }).notNull(),
    serviceChargeRate: numeric('service_charge_rate', { length: 10 } as never).notNull(),
    serviceChargeAmount: numeric('service_charge_amount', { precision: 10, scale: 2 }).notNull(),
    total: numeric('total', { precision: 10, scale: 2 }).notNull(),
    state: billStateEnum('state').notNull().default('GENERATED'),
    generatedBy: uuid('generated_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidReason: text('void_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Note: partial unique index must be created manually in the migration:
  // CREATE UNIQUE INDEX bill_active_per_session_idx
  //   ON bills (session_id)
  //   WHERE state != 'VOIDED';
)

// ── Payment ───────────────────────────────────────────────────────────────────
// Created atomically when a Bill is generated (ACTIVE → BILL_REQUESTED transition).
// A Bill without a corresponding Payment record is an invalid state.

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  billId: uuid('bill_id')
    .notNull()
    .unique() // One payment per bill
    .references(() => bills.id, { onDelete: 'restrict' }),
  provider: paymentProviderEnum('provider').notNull().default('MANUAL'),
  state: paymentStateEnum('state').notNull().default('CREATED'),
  // Phase 2: providerPaymentId, providerResponse, etc.
  confirmedBy: uuid('confirmed_by').references(() => staffUsers.id, { onDelete: 'set null' }),
  capturedAt: timestamp('captured_at', { withTimezone: true }),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export type ServiceRequest = typeof serviceRequests.$inferSelect
export type NewServiceRequest = typeof serviceRequests.$inferInsert
export type Bill = typeof bills.$inferSelect
export type NewBill = typeof bills.$inferInsert
export type Payment = typeof payments.$inferSelect
export type NewPayment = typeof payments.$inferInsert
