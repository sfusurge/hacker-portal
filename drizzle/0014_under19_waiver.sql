CREATE TABLE IF NOT EXISTS "shop_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shop_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"hackathon_id" integer NOT NULL,
	"name" varchar(256) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"cost" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "shop_items_hackathon_id_hackathons_id_fk" FOREIGN KEY ("hackathon_id") REFERENCES "public"."hackathons"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_items_hackathon_id_index" ON "shop_items" USING btree ("hackathon_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "shop_purchases" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shop_purchases_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"hackathon_id" integer NOT NULL,
	"item_id" integer,
	"user_id" integer NOT NULL,
	"item_name" varchar(256) NOT NULL,
	"points_spent" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"note" text,
	"created_by_admin_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "shop_purchases_hackathon_id_hackathons_id_fk" FOREIGN KEY ("hackathon_id") REFERENCES "public"."hackathons"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "shop_purchases_item_id_shop_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."shop_items"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "shop_purchases_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "shop_purchases_created_by_admin_id_user_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_purchases_hackathon_id_index" ON "shop_purchases" USING btree ("hackathon_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_purchases_user_id_index" ON "shop_purchases" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_purchases_item_id_index" ON "shop_purchases" USING btree ("item_id");
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "hs_flagged" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "check_ins" ADD COLUMN IF NOT EXISTS "points_awarded" integer;
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "variable_points" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "points" SET DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "hackathons" ALTER COLUMN "hacking_start" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "hackathons" ALTER COLUMN "submission_deadline" DROP NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_type t
		JOIN pg_namespace n ON n.oid = t.typnamespace
		WHERE t.typname = 'waiver_status' AND n.nspname = 'public'
	) THEN
		CREATE TYPE "public"."waiver_status" AS ENUM('not_required', 'required', 'verified');
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "waiver_status" "public"."waiver_status" DEFAULT 'not_required' NOT NULL;
