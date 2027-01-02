ALTER TABLE "shop_products" ADD COLUMN "checks" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_products" ADD COLUMN "copy" jsonb;