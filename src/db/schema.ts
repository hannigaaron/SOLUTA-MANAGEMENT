import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  bigint,
  date,
  numeric,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const workspaceRef = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" });

// ───────────── Identität, Organisation, Workspaces ─────────────

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const customDomains = pgTable(
  "custom_domains",
  {
    id: id(),
    workspaceId: workspaceRef(),
    hostname: text("hostname").notNull().unique(),
    verificationToken: text("verification_token").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    /** Seite, die unter "/" der Domain gezeigt wird. */
    homePageSlug: text("home_page_slug"),
    lastCheckError: text("last_check_error"),
    createdAt: createdAt(),
  },
  (t) => [index("custom_domains_ws_idx").on(t.workspaceId)],
);

export const passwordResets = pgTable(
  "password_resets",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("password_resets_user_idx").on(t.userId)],
);

/** Abrechnungseinheit. Eine Agentur hat mehrere Workspaces unter einer Organisation. */
export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  plan: text("plan").notNull().default("starter"),
  planStatus: text("plan_status").notNull().default("trialing"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  extraAiCredits: integer("extra_ai_credits").notNull().default(0),
  createdAt: createdAt(),
});

export const workspaces = pgTable("workspaces", {
  id: id(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  industry: text("industry"),
  /** Unternehmensprofil (Angebot, Zielgruppe, Kanäle, Tonalität ...). Kontext für alle KI-Funktionen. */
  profile: jsonb("profile").$type<Record<string, unknown>>().notNull().default({}),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  automationsPaused: boolean("automations_paused").notNull().default(false),
  aiMonthlyBudgetOverride: integer("ai_monthly_budget_override"),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workspaceId: workspaceRef(),
    role: text("role").notNull(), // owner | admin | manager | member | viewer
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.workspaceId] }), index("memberships_ws_idx").on(t.workspaceId)],
);

export const invitations = pgTable("invitations", {
  id: id(),
  workspaceId: workspaceRef(),
  email: text("email").notNull(),
  role: text("role").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ───────────── CRM ─────────────

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    kind: text("kind").notNull().default("open"), // open | won | lost
  },
  (t) => [index("stages_ws_idx").on(t.workspaceId, t.position)],
);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    workspaceId: workspaceRef(),
    stageId: uuid("stage_id").references(() => pipelineStages.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    company: text("company"),
    source: text("source").notNull().default("manual"),
    category: text("category"), // z.B. heiß | warm | kalt, von Regeln oder KI vergeben
    score: integer("score"),
    dealValueCents: integer("deal_value_cents"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    notes: text("notes"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    /** Einwilligung für Marketing-Kontakt (Double-Opt-in-Nachweis liegt in consent_log). */
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    customerSince: timestamp("customer_since", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    index("leads_ws_idx").on(t.workspaceId, t.createdAt),
    index("leads_stage_idx").on(t.workspaceId, t.stageId),
    uniqueIndex("leads_ws_email_uq").on(t.workspaceId, sql`lower(${t.email})`).where(sql`${t.email} is not null`),
  ],
);

export const leadActivities = pgTable(
  "lead_activities",
  {
    id: id(),
    workspaceId: workspaceRef(),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // created | note | stage_changed | email | task | form | automation
    summary: text("summary").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    actorId: uuid("actor_id"),
    createdAt: createdAt(),
  },
  (t) => [index("lead_activities_lead_idx").on(t.leadId, t.createdAt)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    workspaceId: workspaceRef(),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdBy: text("created_by").notNull().default("user"), // user | automation | ai
    createdAt: createdAt(),
  },
  (t) => [index("tasks_ws_idx").on(t.workspaceId, t.doneAt)],
);

export const consentLog = pgTable("consent_log", {
  id: id(),
  workspaceId: workspaceRef(),
  leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
  email: text("email"),
  purpose: text("purpose").notNull(), // marketing_email | contact
  granted: boolean("granted").notNull(),
  text: text("text").notNull(),
  source: text("source").notNull(),
  ip: text("ip"),
  createdAt: createdAt(),
});

// ───────────── Funnels, Seiten, Formulare ─────────────

export type Block =
  | { type: "hero"; headline: string; subline?: string; ctaLabel?: string; ctaTarget?: string }
  | { type: "text"; title?: string; body: string }
  | { type: "bullets"; title?: string; items: string[] }
  | { type: "form"; formId: string; title?: string }
  | { type: "cta"; headline: string; ctaLabel: string; ctaTarget: string }
  | { type: "faq"; items: { q: string; a: string }[] };

export const funnels = pgTable("funnels", {
  id: id(),
  workspaceId: workspaceRef(),
  name: text("name").notNull(),
  goal: text("goal"),
  createdAt: createdAt(),
});

export const pages = pgTable(
  "pages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    funnelId: uuid("funnel_id").references(() => funnels.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("landing"), // landing | thanks | sales | booking
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    blocks: jsonb("blocks").$type<Block[]>().notNull().default([]),
    theme: jsonb("theme").$type<{ primary: string; font: string }>().notNull().default({ primary: "#1f4d3f", font: "sans" }),
    published: boolean("published").notNull().default(false),
    views: integer("views").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("pages_ws_slug_uq").on(t.workspaceId, t.slug)],
);

export type FormField = { key: string; label: string; type: "text" | "email" | "tel" | "textarea"; required: boolean };

export const forms = pgTable("forms", {
  id: id(),
  workspaceId: workspaceRef(),
  name: text("name").notNull(),
  fields: jsonb("fields").$type<FormField[]>().notNull(),
  consentText: text("consent_text").notNull(),
  requireConsent: boolean("require_consent").notNull().default(true),
  successPageSlug: text("success_page_slug"),
  successMessage: text("success_message").notNull().default("Danke! Wir melden uns bei dir."),
  submissionsCount: integer("submissions_count").notNull().default(0),
  createdAt: createdAt(),
});

export const formSubmissions = pgTable(
  "form_submissions",
  {
    id: id(),
    workspaceId: workspaceRef(),
    formId: uuid("form_id").notNull().references(() => forms.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    data: jsonb("data").$type<Record<string, string>>().notNull(),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("form_submissions_form_idx").on(t.formId, t.createdAt)],
);

// ───────────── Automatisierung, Job-Queue ─────────────

export type AutomationStep = {
  id: string;
  type: string;
  config: Record<string, unknown>;
};

export const automations = pgTable(
  "automations",
  {
    id: id(),
    workspaceId: workspaceRef(),
    name: text("name").notNull(),
    description: text("description"),
    triggerType: text("trigger_type").notNull(),
    triggerConfig: jsonb("trigger_config").$type<Record<string, unknown>>().notNull().default({}),
    steps: jsonb("steps").$type<AutomationStep[]>().notNull().default([]),
    status: text("status").notNull().default("draft"), // draft | active | paused
    templateKey: text("template_key"),
    createdBy: text("created_by").notNull().default("user"),
    createdAt: createdAt(),
  },
  (t) => [index("automations_ws_trigger_idx").on(t.workspaceId, t.triggerType, t.status)],
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: id(),
    workspaceId: workspaceRef(),
    automationId: uuid("automation_id").notNull().references(() => automations.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("queued"), // queued | running | waiting | succeeded | failed | cancelled
    isTest: boolean("is_test").notNull().default(false),
    idempotencyKey: text("idempotency_key").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    stepsSnapshot: jsonb("steps_snapshot").$type<AutomationStep[]>().notNull(),
    currentStep: integer("current_step").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("runs_idem_uq").on(t.automationId, t.idempotencyKey),
    index("runs_ws_idx").on(t.workspaceId, t.createdAt),
  ],
);

export const automationRunSteps = pgTable(
  "automation_run_steps",
  {
    id: id(),
    runId: uuid("run_id").notNull().references(() => automationRuns.id, { onDelete: "cascade" }),
    workspaceId: workspaceRef(),
    stepIndex: integer("step_index").notNull(),
    stepType: text("step_type").notNull(),
    status: text("status").notNull(), // succeeded | failed | skipped | waiting
    attempt: integer("attempt").notNull().default(1),
    output: jsonb("output").$type<Record<string, unknown>>().notNull().default({}),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("run_steps_run_idx").on(t.runId, t.stepIndex)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    workspaceId: uuid("workspace_id"),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("pending"), // pending | running | done | failed
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(4),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lastError: text("last_error"),
    dedupeKey: text("dedupe_key"),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("jobs_due_idx").on(t.status, t.runAt),
    uniqueIndex("jobs_dedupe_uq").on(t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
  ],
);

// ───────────── Kommunikation ─────────────

/** Postausgang. Nichts wird versendet, ohne dass status = approved und ein Versand-Provider konfiguriert ist. */
export const outboundMessages = pgTable(
  "outbound_messages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    purpose: text("purpose").notNull().default("transactional"), // transactional | marketing
    status: text("status").notNull().default("draft"), // draft | approved | sent | failed | rejected
    error: text("error"),
    createdBy: text("created_by").notNull().default("user"),
    runId: uuid("run_id"),
    approvedBy: uuid("approved_by"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("outbound_ws_idx").on(t.workspaceId, t.status)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    workspaceId: workspaceRef(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_ws_idx").on(t.workspaceId, t.createdAt)],
);

// ───────────── Marketing, Produkte, Agenten ─────────────

export const contentItems = pgTable(
  "content_items",
  {
    id: id(),
    workspaceId: workspaceRef(),
    platform: text("platform").notNull(), // instagram | linkedin | facebook | newsletter | blog | other
    format: text("format").notNull().default("post"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    status: text("status").notNull().default("idea"), // idea | draft | approved | published
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    createdBy: text("created_by").notNull().default("user"),
    createdAt: createdAt(),
  },
  (t) => [index("content_ws_idx").on(t.workspaceId, t.scheduledFor)],
);

export const products = pgTable("products", {
  id: id(),
  workspaceId: workspaceRef(),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("guide"),
  audience: text("audience"),
  outline: jsonb("outline").$type<string[]>().notNull().default([]),
  content: text("content").notNull().default(""),
  status: text("status").notNull().default("draft"),
  funnelId: uuid("funnel_id").references(() => funnels.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const aiAgents = pgTable("ai_agents", {
  id: id(),
  workspaceId: workspaceRef(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  instructions: text("instructions").notNull(),
  tone: text("tone"),
  allowedTools: jsonb("allowed_tools").$type<string[]>().notNull().default([]),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: createdAt(),
});

// ───────────── KI-Gespräche, Freigaben, Nutzung ─────────────

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    workspaceId: workspaceRef(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("Neues Gespräch"),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_ws_idx").on(t.workspaceId, t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    workspaceId: workspaceRef(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // user | assistant
    /** Anthropic-Content-Blöcke (Text, tool_use, tool_result) */
    content: jsonb("content").$type<unknown>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conv_idx").on(t.conversationId, t.createdAt)],
);

/** Kritische KI-Aktionen warten hier auf eine ausdrückliche Bestätigung. */
export const pendingActions = pgTable(
  "pending_actions",
  {
    id: id(),
    workspaceId: workspaceRef(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    summary: text("summary").notNull(),
    status: text("status").notNull().default("pending"), // pending | approved | rejected | executed | failed
    result: jsonb("result").$type<unknown>(),
    createdAt: createdAt(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("pending_ws_idx").on(t.workspaceId, t.status)],
);

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    workspaceId: workspaceRef(),
    userId: uuid("user_id"),
    kind: text("kind").notNull(), // command | generate | agent | help
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** Interne Einheit: 1 Credit = 1.000 gewichtete Tokens (siehe lib/plans.ts) */
    credits: bigint("credits", { mode: "number" }).notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ai_usage_ws_idx").on(t.workspaceId, t.createdAt)],
);

// ───────────── Integrationen, Audit, Webhooks ─────────────

export const integrations = pgTable(
  "integrations",
  {
    id: id(),
    workspaceId: workspaceRef(),
    provider: text("provider").notNull(),
    status: text("status").notNull().default("connected"), // connected | error | revoked
    /** AES-256-GCM verschlüsselt (siehe lib/crypto.ts). Nie im Klartext, nie im Frontend. */
    credentialsEnc: text("credentials_enc"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("integrations_ws_provider_uq").on(t.workspaceId, t.provider)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    workspaceId: uuid("workspace_id"),
    actorId: uuid("actor_id"),
    actorType: text("actor_type").notNull().default("user"), // user | ai | automation | system
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_ws_idx").on(t.workspaceId, t.createdAt)],
);

/** Gemeinsamer Speicher für Rate-Limits, damit mehrere Instanzen dieselben Zähler nutzen. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("rate_limits_reset_idx").on(t.resetAt)],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    payload: jsonb("payload").$type<unknown>().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("webhook_events_uq").on(t.provider, t.externalId)],
);

// ───────────── Dropshipping: Produkt-Tests ─────────────

export const shopSuppliers = pgTable("shop_suppliers", {
  id: id(),
  workspaceId: workspaceRef(),
  name: text("name").notNull(),
  contact: text("contact"),
  url: text("url"),
  leadTimeDays: integer("lead_time_days"),
  notes: text("notes"),
  createdAt: createdAt(),
});

export const shopProducts = pgTable(
  "shop_products",
  {
    id: id(),
    workspaceId: workspaceRef(),
    name: text("name").notNull(),
    supplierUrl: text("supplier_url"),
    notes: text("notes"),
    status: text("status").notNull().default("idea"), // idea | testing | scaling | stopped
    /** Alle Beträge in Cent. Verkaufspreis ist brutto. */
    sellPriceCents: integer("sell_price_cents").notNull().default(0),
    vatPct: numeric("vat_pct", { precision: 5, scale: 2 }).notNull().default("19"),
    cogsCents: integer("cogs_cents").notNull().default(0),
    shippingCostCents: integer("shipping_cost_cents").notNull().default(0),
    feePct: numeric("fee_pct", { precision: 5, scale: 2 }).notNull().default("2.9"),
    feeFixedCents: integer("fee_fixed_cents").notNull().default(30),
    returnRatePct: numeric("return_rate_pct", { precision: 5, scale: 2 }).notNull().default("10"),
    /** Annahmen für die Vorab-Rechnung. */
    assumedCpcCents: integer("assumed_cpc_cents"),
    assumedCvrPct: numeric("assumed_cvr_pct", { precision: 5, scale: 2 }),
    testBudgetCents: integer("test_budget_cents").notNull().default(15000),
    testDays: integer("test_days").notNull().default(7),
    startedAt: timestamp("started_at", { withTimezone: true }),
    /** Shopify: SKU, Produkt-ID oder exakter Produkttitel. Damit ordnet der Abgleich Bestellpositionen zu. */
    shopifyRef: text("shopify_ref"),
    /** Meta: Textteil, der im Kampagnennamen vorkommt. Leer heißt: Produktname. */
    metaRef: text("meta_ref"),
    supplierId: uuid("supplier_id").references(() => shopSuppliers.id, { onDelete: "set null" }),
    /** Antworten des Produkt-Checks: Frage-Schlüssel zu ja oder nein. */
    checks: jsonb("checks").$type<Record<string, string>>().notNull().default({}),
    /** Von der KI erzeugte Textentwürfe. */
    copy: jsonb("copy").$type<{ description: string; hooks: string[]; adTexts: string[]; faq: { q: string; a: string }[] } | null>(),
    createdAt: createdAt(),
  },
  (t) => [index("shop_products_ws_idx").on(t.workspaceId, t.status)],
);

export const shopAdSpend = pgTable(
  "shop_ad_spend",
  {
    id: id(),
    workspaceId: workspaceRef(),
    productId: uuid("product_id").notNull().references(() => shopProducts.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    spendCents: integer("spend_cents").notNull(),
    clicks: integer("clicks"),
    source: text("source").notNull().default("manual"), // manual | csv
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("shop_ad_spend_day_uq").on(t.productId, t.day)],
);

export const shopOrders = pgTable(
  "shop_orders",
  {
    id: id(),
    workspaceId: workspaceRef(),
    productId: uuid("product_id").notNull().references(() => shopProducts.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    orderedAt: date("ordered_at", { mode: "string" }).notNull(),
    quantity: integer("quantity").notNull().default(1),
    grossCents: integer("gross_cents").notNull(),
    refundCents: integer("refund_cents").notNull().default(0),
    source: text("source").notNull().default("manual"), // manual | csv
    /** Abwicklung: new | ordered | shipped | delivered | problem */
    fulfillment: text("fulfillment").notNull().default("new"),
    trackingNo: text("tracking_no"),
    supplierOrderedOn: date("supplier_ordered_on", { mode: "string" }),
    shippedOn: date("shipped_on", { mode: "string" }),
    deliveredOn: date("delivered_on", { mode: "string" }),
    /** Tatsächliche Kosten beim Lieferanten für diese Bestellung inklusive Versand. Leer heißt: Plankosten des Produkts. */
    supplierCostCents: integer("supplier_cost_cents"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("shop_orders_ext_uq").on(t.workspaceId, t.externalId), index("shop_orders_product_idx").on(t.productId, t.orderedAt)],
);

export const shopTickets = pgTable(
  "shop_tickets",
  {
    id: id(),
    workspaceId: workspaceRef(),
    orderId: uuid("order_id").references(() => shopOrders.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    note: text("note"),
    status: text("status").notNull().default("open"), // open | done
    dueOn: date("due_on", { mode: "string" }),
    createdAt: createdAt(),
  },
  (t) => [index("shop_tickets_ws_idx").on(t.workspaceId, t.status)],
);

/** Laufende Kosten ohne Bezug zu einem Produkt, zum Beispiel Shop-System, Tools, Domain. */
export const shopCosts = pgTable("shop_costs", {
  id: id(),
  workspaceId: workspaceRef(),
  name: text("name").notNull(),
  amountCents: integer("amount_cents").notNull(),
  kind: text("kind").notNull().default("monthly"), // monthly | once
  /** Erster Monat der Kosten, immer der 1. des Monats. Bei einmalig der Monat der Zahlung. */
  startMonth: date("start_month", { mode: "string" }).notNull(),
  endMonth: date("end_month", { mode: "string" }),
  createdAt: createdAt(),
});

export const shopCreatives = pgTable("shop_creatives", {
  id: id(),
  workspaceId: workspaceRef(),
  productId: uuid("product_id").notNull().references(() => shopProducts.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("video"), // video | image | text
  hook: text("hook"),
  status: text("status").notNull().default("idea"), // idea | produced | live | paused | winner | loser
  notes: text("notes"),
  createdAt: createdAt(),
});

/** Zugangsschlüssel für externe Programme, zum Beispiel Claude über MCP. Nur der Hash wird gespeichert. */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: id(),
    workspaceId: workspaceRef(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("api_tokens_hash_uq").on(t.tokenHash)],
);
