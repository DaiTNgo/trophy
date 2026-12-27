CREATE TABLE "misa_contacts" (
	"misa_id" text PRIMARY KEY NOT NULL,
	"contact_code" text NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"account_name" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"misa_modified_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "misa_customer_sync_state" (
	"id" integer PRIMARY KEY NOT NULL,
	"watermark" timestamp with time zone,
	"backfilled_at" timestamp with time zone,
	"backfill_next_page" integer DEFAULT 0 NOT NULL,
	"last_synced_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "misa_customers" (
	"misa_id" text PRIMARY KEY NOT NULL,
	"account_number" text NOT NULL,
	"account_name" text NOT NULL,
	"tax_code" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"is_personal" boolean DEFAULT false NOT NULL,
	"misa_modified_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "misa_contacts_contact_code_idx" ON "misa_contacts" USING btree ("contact_code");--> statement-breakpoint
CREATE INDEX "misa_contacts_account_name_idx" ON "misa_contacts" USING btree ("account_name");--> statement-breakpoint
CREATE INDEX "misa_contacts_phone_idx" ON "misa_contacts" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "misa_contacts_email_idx" ON "misa_contacts" USING btree ("email");--> statement-breakpoint
CREATE INDEX "misa_customers_account_number_idx" ON "misa_customers" USING btree ("account_number");--> statement-breakpoint
CREATE INDEX "misa_customers_tax_code_idx" ON "misa_customers" USING btree ("tax_code");--> statement-breakpoint
CREATE INDEX "misa_customers_phone_idx" ON "misa_customers" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "misa_customers_email_idx" ON "misa_customers" USING btree ("email");