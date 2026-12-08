CREATE TABLE IF NOT EXISTS "challenges" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "challenges_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"hackathon_id" integer NOT NULL,
	"title" varchar(1024) NOT NULL,
	"description" varchar(2048) DEFAULT '',
	"long_description" text,
	"color" varchar(128) DEFAULT '#6466F1' NOT NULL,
	"lowest_points" integer DEFAULT 5 NOT NULL,
	"highest_points" integer DEFAULT 5 NOT NULL,
	"max_completions" integer DEFAULT 1 NOT NULL,
	"variable_points" boolean DEFAULT false NOT NULL,
	"event_type" "public"."event_type_enum",
	CONSTRAINT "challenges_hackathon_id_hackathons_id_fk" FOREIGN KEY ("hackathon_id") REFERENCES "public"."hackathons"("id") ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "challenges_hackathon_id_index" ON "challenges" USING btree ("hackathon_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "challenge_completions" (
	"challenge_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"points_awarded" integer NOT NULL,
	"completed_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_completions_challenge_id_user_id_pk" PRIMARY KEY("challenge_id","user_id"),
	CONSTRAINT "challenge_completions_challenge_id_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."challenges"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "challenge_completions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "challenge_completions_user_id_index" ON "challenge_completions" USING btree ("user_id");
--> statement-breakpoint
ALTER TABLE "challenge_completions" DROP CONSTRAINT IF EXISTS "challenge_completions_challenge_id_user_id_pk";
--> statement-breakpoint
ALTER TABLE "challenge_completions" DROP CONSTRAINT IF EXISTS "challenge_completions_pkey";
--> statement-breakpoint
ALTER TABLE "challenge_completions" ADD COLUMN IF NOT EXISTS "id" integer GENERATED ALWAYS AS IDENTITY NOT NULL;
--> statement-breakpoint
ALTER TABLE "challenge_completions" ADD CONSTRAINT "challenge_completions_pkey" PRIMARY KEY("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "challenge_completions_challenge_user_idx" ON "challenge_completions" USING btree ("challenge_id","user_id");
