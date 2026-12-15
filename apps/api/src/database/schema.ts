import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  doublePrecision,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// ---------------------------------------------------------------------------
// Application tables
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash'),
    createdAt: at('created_at').notNull().defaultNow(),
    stripeCustomerId: text('stripe_customer_id'),
    /** The code this user shares, e.g. "PAUL-7K2Q". Created on first use. */
    referralCode: text('referral_code'),
    /** Who referred this user. One level only: nobody earns on a referral's referrals. */
    referredBy: text('referred_by'),
  },
  (t) => [
    uniqueIndex('users_email_idx').on(t.email),
    uniqueIndex('users_stripe_customer_idx').on(t.stripeCustomerId),
    uniqueIndex('users_referral_code_idx').on(t.referralCode),
  ],
);

export const CITIES = ['douala', 'yaounde', 'bafoussam', 'autre'] as const;
export const FINISHES = ['eco', 'std', 'moy'] as const;
export const ROLES = ['owner', 'chef'] as const;
export const PLAN_IDS = ['ess', 'ser', 'pre'] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const STEP_STATUSES = ['todo', 'submitted', 'validated'] as const;

export type City = (typeof CITIES)[number];
export type Finish = (typeof FINISHES)[number];
export type ProjectRole = (typeof ROLES)[number];
export type StepStatus = (typeof STEP_STATUSES)[number];

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    /** Short public reference, e.g. "A27". Shown instead of the owner's name. */
    code: text('code').notNull(),
    name: text('name').notNull(),
    city: text('city', { enum: CITIES }).notNull(),
    surfaceM2: integer('surface_m2').notNull(),
    finish: text('finish', { enum: FINISHES }).notNull(),
    /** Site position, never shown to anyone: only distances are. */
    siteLat: doublePrecision('site_lat'),
    siteLng: doublePrecision('site_lng'),
    createdAt: at('created_at').notNull().defaultNow(),
    /** Subscription of this project, mirrored from Stripe webhooks. */
    plan: text('plan', { enum: PLAN_IDS }),
    billingInterval: text('billing_interval', { enum: ['month', 'half', 'year'] }),
    subscriptionStatus: text('subscription_status'),
    stripeSubscriptionId: text('stripe_subscription_id'),
    currentPeriodEnd: at('current_period_end'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  },
  (t) => [
    uniqueIndex('projects_code_idx').on(t.code),
    uniqueIndex('projects_subscription_idx').on(t.stripeSubscriptionId),
    check('surface_positive', sql`${t.surfaceM2} > 0`),
  ],
);

export const projectMembers = pgTable(
  'project_members',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ROLES }).notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index('project_members_user_idx').on(t.userId)],
);

export const DOCUMENT_KINDS = ['titre-foncier', 'permis-de-construire'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

/** Private owner attachments, independent of steps and signed site photos. */
export const projectDocuments = pgTable(
  'project_documents',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: DOCUMENT_KINDS }).notNull(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    content: bytea('content').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [index('project_documents_project_idx').on(t.projectId)],
);

export const steps = pgTable(
  'steps',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    /** Planned amount for this step, in euro cents. */
    amountCents: integer('amount_cents').notNull(),
    plannedFor: text('planned_for'), // "YYYY-MM"
    status: text('status', { enum: STEP_STATUSES }).notNull().default('todo'),
    submittedAt: at('submitted_at'),
    validatedAt: at('validated_at'),
    validatedBy: text('validated_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('steps_project_position_idx').on(t.projectId, t.position),
    check('amount_non_negative', sql`${t.amountCents} >= 0`),
  ],
);

export const invites = pgTable(
  'invites',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** Stored as the SHA-256 of the code: a leaked table gives nobody access. */
    codeHash: text('code_hash').notNull(),
    /** Last four characters, to show the owner which code is active. */
    codeHint: text('code_hint').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
    usedBy: text('used_by').references(() => users.id, { onDelete: 'set null' }),
    usedAt: at('used_at'),
    revokedAt: at('revoked_at'),
  },
  (t) => [uniqueIndex('invites_code_hash_idx').on(t.codeHash), index('invites_project_idx').on(t.projectId)],
);

/** A phone's signing key. The private half never leaves the phone (WebCrypto, non-extractable). */
export const devices = pgTable(
  'devices',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    publicKeyJwk: jsonb('public_key_jwk').$type<Record<string, unknown>>().notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [index('devices_user_idx').on(t.userId)],
);

/** "Photograph the north wall with code 4821 on a sheet of paper, within 2 hours." */
export const challenges = pgTable(
  'challenges',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => steps.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    instruction: text('instruction').notNull(),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
    fulfilledBy: text('fulfilled_by'),
  },
  (t) => [index('challenges_project_idx').on(t.projectId)],
);

export const proofs = pgTable(
  'proofs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => steps.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    deviceId: text('device_id').references(() => devices.id, { onDelete: 'set null' }),
    challengeId: text('challenge_id').references(() => challenges.id, { onDelete: 'set null' }),
    storageKey: text('storage_key').notNull(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    sha256: text('sha256').notNull(),
    signature: text('signature').notNull(),
    capturedAt: at('captured_at').notNull(),
    receivedAt: at('received_at').notNull().defaultNow(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    accuracyM: doublePrecision('accuracy_m').notNull(),
    note: text('note'),
  },
  (t) => [
    uniqueIndex('proofs_sha256_idx').on(t.sha256),
    index('proofs_project_step_idx').on(t.projectId, t.stepId),
  ],
);

export const ISSUE_KINDS = ['retard', 'malfacon', 'autre'] as const;
export const ISSUE_STATUSES = ['open', 'answered', 'resolved'] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

/** A problem the owner raises on a step: the chef must answer it in writing; a defect blocks validation. */
export const issues = pgTable(
  'issues',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => steps.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ISSUE_KINDS }).notNull(),
    description: text('description').notNull(),
    status: text('status', { enum: ISSUE_STATUSES }).notNull().default('open'),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: at('created_at').notNull().defaultNow(),
    answer: text('answer'),
    newDate: text('new_date'),
    answeredBy: text('answered_by').references(() => users.id, { onDelete: 'set null' }),
    answeredAt: at('answered_at'),
    resolvedAt: at('resolved_at'),
  },
  (t) => [index('issues_project_idx').on(t.projectId, t.status)],
);

/** One reward per referred user, paid on their first paid invoice. The unique key makes it once only. */
export const referralRewards = pgTable(
  'referral_rewards',
  {
    refereeId: text('referee_id').primaryKey(),
    referrerId: text('referrer_id').notNull(),
    invoiceId: text('invoice_id').notNull(),
    referrerCredited: boolean('referrer_credited').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [index('referral_rewards_referrer_idx').on(t.referrerId)],
);

/** Stripe events already handled, so a redelivered webhook does nothing twice. */
export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  processedAt: at('processed_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Authentication state (@nestjs/authentication). Sessions are stored by the
// SHA-256 of the cookie value, so nothing here can be replayed.
// ---------------------------------------------------------------------------

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    lastActiveAt: at('last_active_at').notNull(),
    mfa: text('mfa', { enum: ['pending', 'verified'] }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId), index('sessions_expires_at_idx').on(t.expiresAt)],
);
