CREATE TABLE "quote" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"contact_id" text,
	"status" text DEFAULT 'borrador' NOT NULL,
	"origin" text DEFAULT 'manual' NOT NULL,
	"data" jsonb NOT NULL,
	"request" jsonb,
	"sheet_date" text NOT NULL,
	"external_key" text,
	"number" text,
	"total_cents" bigint,
	"detail" text,
	"push_pending" boolean DEFAULT false NOT NULL,
	"pushed_at" timestamp,
	"requested_at" timestamp,
	"sent_at" timestamp,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lead" ALTER COLUMN "amount_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "quote" ADD CONSTRAINT "quote_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote" ADD CONSTRAINT "quote_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quote_org_external_uq" ON "quote" USING btree ("organization_id","external_key");--> statement-breakpoint
CREATE INDEX "quote_org_created_idx" ON "quote" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "quote_org_contact_idx" ON "quote" USING btree ("organization_id","contact_id");--> statement-breakpoint
CREATE INDEX "quote_status_idx" ON "quote" USING btree ("status");