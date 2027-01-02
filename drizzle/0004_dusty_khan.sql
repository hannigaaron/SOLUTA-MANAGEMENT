CREATE TABLE "shop_ad_spend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"day" date NOT NULL,
	"spend_cents" integer NOT NULL,
	"clicks" integer,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"ordered_at" date NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"gross_cents" integer NOT NULL,
	"refund_cents" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"supplier_url" text,
	"notes" text,
	"status" text DEFAULT 'idea' NOT NULL,
	"sell_price_cents" integer DEFAULT 0 NOT NULL,
	"vat_pct" numeric(5, 2) DEFAULT '19' NOT NULL,
	"cogs_cents" integer DEFAULT 0 NOT NULL,
	"shipping_cost_cents" integer DEFAULT 0 NOT NULL,
	"fee_pct" numeric(5, 2) DEFAULT '2.9' NOT NULL,
	"fee_fixed_cents" integer DEFAULT 30 NOT NULL,
	"return_rate_pct" numeric(5, 2) DEFAULT '10' NOT NULL,
	"assumed_cpc_cents" integer,
	"assumed_cvr_pct" numeric(5, 2),
	"test_budget_cents" integer DEFAULT 15000 NOT NULL,
	"test_days" integer DEFAULT 7 NOT NULL,
	"started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shop_ad_spend" ADD CONSTRAINT "shop_ad_spend_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_ad_spend" ADD CONSTRAINT "shop_ad_spend_product_id_shop_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."shop_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_product_id_shop_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."shop_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_products" ADD CONSTRAINT "shop_products_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shop_ad_spend_day_uq" ON "shop_ad_spend" USING btree ("product_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "shop_orders_ext_uq" ON "shop_orders" USING btree ("workspace_id","external_id");--> statement-breakpoint
CREATE INDEX "shop_orders_product_idx" ON "shop_orders" USING btree ("product_id","ordered_at");--> statement-breakpoint
CREATE INDEX "shop_products_ws_idx" ON "shop_products" USING btree ("workspace_id","status");