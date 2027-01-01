CREATE TABLE "shop_costs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"kind" text DEFAULT 'monthly' NOT NULL,
	"start_month" date NOT NULL,
	"end_month" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_creatives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'video' NOT NULL,
	"hook" text,
	"status" text DEFAULT 'idea' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contact" text,
	"url" text,
	"lead_time_days" integer,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"order_id" uuid,
	"subject" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'open' NOT NULL,
	"due_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "fulfillment" text DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "tracking_no" text;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "supplier_ordered_on" date;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "shipped_on" date;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "delivered_on" date;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD COLUMN "supplier_cost_cents" integer;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "shop_costs" ADD CONSTRAINT "shop_costs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_creatives" ADD CONSTRAINT "shop_creatives_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_creatives" ADD CONSTRAINT "shop_creatives_product_id_shop_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."shop_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_suppliers" ADD CONSTRAINT "shop_suppliers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_tickets" ADD CONSTRAINT "shop_tickets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_tickets" ADD CONSTRAINT "shop_tickets_order_id_shop_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."shop_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_tickets_ws_idx" ON "shop_tickets" USING btree ("workspace_id","status");--> statement-breakpoint
ALTER TABLE "shop_products" ADD CONSTRAINT "shop_products_supplier_id_shop_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."shop_suppliers"("id") ON DELETE set null ON UPDATE no action;