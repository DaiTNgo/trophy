CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "article_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "article_category_links" (
	"article_id" text NOT NULL,
	"category_id" text NOT NULL,
	CONSTRAINT "article_category_links_article_id_category_id_pk" PRIMARY KEY("article_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "article_product_links" (
	"article_id" text NOT NULL,
	"product_id" integer NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "article_product_links_article_id_product_id_pk" PRIMARY KEY("article_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "articles" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"excerpt" text,
	"content_html" text DEFAULT '' NOT NULL,
	"content_json" text,
	"featured_image_url" text,
	"featured_image_alt" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"author_id" text,
	"published_at" timestamp with time zone,
	"meta_title" text,
	"meta_description" text,
	"og_image_url" text,
	"canonical_url" text,
	"view_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bankhub_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"org_tax_no" text,
	"bank_code" text,
	"bank_account_number" text,
	"domain_website" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_color" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"hex_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_translations" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_key" text NOT NULL,
	"field_name" text NOT NULL,
	"locale" text NOT NULL,
	"value" text NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customization_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_key" text NOT NULL,
	"ownership_type" text,
	"shopper_draft_id" text,
	"shopper_field_id" text,
	"expires_at" timestamp with time zone,
	"expiry_protected" boolean DEFAULT false NOT NULL,
	"cleanup_last_error" text,
	"object_key" text NOT NULL,
	"preview_object_key" text,
	"mime_type" text NOT NULL,
	"width_px" integer,
	"height_px" integer,
	"byte_size" integer NOT NULL,
	"page_count" integer,
	"width_pt" real,
	"height_pt" real,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customization_clipart_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"source_asset_id" text NOT NULL,
	"name" text NOT NULL,
	"file_name" text,
	"preview_url" text NOT NULL,
	"mime_type" text NOT NULL,
	"source_width_px" integer,
	"source_height_px" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customization_clipart_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customization_design_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"design_id" text NOT NULL,
	"revision" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"document_json" text NOT NULL,
	"validation_json" text,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"frozen_at" text
);
--> statement-breakpoint
CREATE TABLE "customization_designs" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"template_revision_id" text NOT NULL,
	"current_revision" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customization_exports" (
	"id" text PRIMARY KEY NOT NULL,
	"design_revision_id" text NOT NULL,
	"profile_revision" integer DEFAULT 1 NOT NULL,
	"format" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"object_key" text,
	"error" text,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"completed_at" text
);
--> statement-breakpoint
CREATE TABLE "customization_template_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"template_id" text NOT NULL,
	"revision" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"preview_asset_key" text,
	"preview_url" text NOT NULL,
	"preview_width_px" integer DEFAULT 0 NOT NULL,
	"preview_height_px" integer DEFAULT 0 NOT NULL,
	"blocks_json" text DEFAULT '[]' NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"published_at" text
);
--> statement-breakpoint
CREATE TABLE "customization_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"active_revision_id" text,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "font_family" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"regular_asset_id" text,
	"bold_asset_id" text,
	"italic_asset_id" text,
	"bold_italic_asset_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "misa_deletion_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"misa_product_id" integer NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" text NOT NULL,
	"last_error" text,
	"completed_at" text,
	"lease_token" text,
	"lease_expires_at" text,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_item_media_transfer_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"transfer_id" text NOT NULL,
	"role" text NOT NULL,
	"field_id" text,
	"source_asset_id" text NOT NULL,
	"source_object_key" text NOT NULL,
	"target_object_key" text NOT NULL,
	"source_preview_object_key" text,
	"target_preview_object_key" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_item_media_transfers" (
	"id" text PRIMARY KEY NOT NULL,
	"order_item_id" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"last_error" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_amount" integer NOT NULL,
	"line_subtotal_amount" integer NOT NULL,
	"product_snapshot_json" text NOT NULL,
	"variant_snapshot_json" text NOT NULL,
	"background_snapshot_json" text,
	"customization_snapshot_json" text,
	"production_status" text DEFAULT 'not_required' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_number" text NOT NULL,
	"idempotency_key" text,
	"payment_status" text DEFAULT 'pending' NOT NULL,
	"payment_method" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"customer_email" text,
	"notes" text,
	"vat_details_json" text,
	"primary_address_json" text NOT NULL,
	"shipping_address_json" text,
	"ship_to_different_address" boolean DEFAULT false NOT NULL,
	"ward_code" text,
	"subtotal_amount" integer NOT NULL,
	"vat_amount" integer DEFAULT 0 NOT NULL,
	"total_amount" integer NOT NULL,
	"quote_snapshot_json" text,
	"currency_code" text DEFAULT 'VND' NOT NULL,
	"item_count" integer NOT NULL,
	"misa_sync_status" text DEFAULT 'pending' NOT NULL,
	"misa_sale_order_id" text,
	"misa_sale_order_no" text,
	"misa_last_error" text,
	"misa_attempt_count" integer DEFAULT 0 NOT NULL,
	"misa_synced_at" timestamp with time zone,
	"misa_next_attempt_at" timestamp with time zone,
	"misa_payment_synced_amount" integer DEFAULT 0 NOT NULL,
	"misa_payment_attempt_count" integer DEFAULT 0 NOT NULL,
	"misa_payment_next_attempt_at" timestamp with time zone,
	"misa_payment_last_error" text,
	"misa_order_status" text,
	"misa_revenue_status" text,
	"misa_pay_status" text,
	"misa_status_checked_at" timestamp with time zone,
	"bankhub_status" text DEFAULT 'pending' NOT NULL,
	"bankhub_last_error" text,
	"bankhub_initialized_at" timestamp with time zone,
	"payment_description" text,
	"viet_qr_url" text,
	"bankhub_bank_json" text,
	"paid_amount" integer DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'jetpay_bankhub' NOT NULL,
	"trans_id" text NOT NULL,
	"bank_trans_id" text,
	"order_id" integer,
	"order_ref" text,
	"amount" integer NOT NULL,
	"description" text,
	"trans_time" timestamp with time zone,
	"confirm_type" integer,
	"match_status" text NOT NULL,
	"webhook_msg_id" text,
	"response_json" text NOT NULL,
	"raw_record_json" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pricing_config_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"payload_json" text NOT NULL,
	"source_file_key" text,
	"source_file_name" text,
	"uploaded_by" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"restored_from_version_id" integer
);
--> statement-breakpoint
CREATE TABLE "product_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_key" text NOT NULL,
	"object_key" text NOT NULL,
	"preview_object_key" text,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"width_px" integer,
	"height_px" integer,
	"byte_size" integer NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_attributes" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"name" text NOT NULL,
	"value" text NOT NULL,
	"unit" text,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"handle" text NOT NULL,
	"description" text,
	"image_url" text,
	"visibility" text DEFAULT 'public' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_category_links" (
	"product_id" integer NOT NULL,
	"category_id" integer NOT NULL,
	CONSTRAINT "product_category_links_product_id_category_id_pk" PRIMARY KEY("product_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "product_collection_links" (
	"product_id" integer NOT NULL,
	"collection_id" integer NOT NULL,
	CONSTRAINT "product_collection_links_product_id_collection_id_pk" PRIMARY KEY("product_id","collection_id")
);
--> statement-breakpoint
CREATE TABLE "product_collections" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"handle" text NOT NULL,
	"image_url" text,
	"position" integer DEFAULT 0 NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_customizations" (
	"product_id" integer PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"canvas_width_px" integer,
	"canvas_height_px" integer,
	"layers_json" text DEFAULT '[]' NOT NULL,
	"form_fields_json" text DEFAULT '[]' NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"asset_id" text NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_option_values" (
	"id" serial PRIMARY KEY NOT NULL,
	"option_id" integer NOT NULL,
	"value" text NOT NULL,
	"color_hex" text,
	"swatch_asset_id" text,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_options" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"title" text NOT NULL,
	"display_type" text DEFAULT 'text' NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_variant_attributes" (
	"id" serial PRIMARY KEY NOT NULL,
	"write_token" text,
	"variant_id" integer NOT NULL,
	"name" text NOT NULL,
	"value" text NOT NULL,
	"unit" text,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_variant_customization_media" (
	"variant_id" integer PRIMARY KEY NOT NULL,
	"asset_id" text NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "product_variant_customization_media_asset_id_unique" UNIQUE("asset_id")
);
--> statement-breakpoint
CREATE TABLE "product_variant_media" (
	"variant_id" integer NOT NULL,
	"asset_id" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "product_variant_media_variant_id_asset_id_pk" PRIMARY KEY("variant_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "product_variant_option_values" (
	"variant_id" integer NOT NULL,
	"option_value_id" integer NOT NULL,
	CONSTRAINT "product_variant_option_values_variant_id_option_value_id_pk" PRIMARY KEY("variant_id","option_value_id")
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"write_token" text,
	"product_id" integer NOT NULL,
	"title" text NOT NULL,
	"sku" text,
	"misa_product_id" integer,
	"misa_product_code" text,
	"misa_sync_status" text DEFAULT 'pending' NOT NULL,
	"misa_last_error" text,
	"misa_synced_at" timestamp with time zone,
	"price_amount" integer,
	"reference_price_amount" integer,
	"vat_rate" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"position" integer NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"handle" text NOT NULL,
	"description" text,
	"why_this_product_html" text,
	"specifications_html" text,
	"shipping_html" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"thumbnail_asset_id" text,
	"hover_asset_id" text,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"customization_operation_token" text,
	"customization_operation_expires_at" text,
	"deleted_at" text
);
--> statement-breakpoint
CREATE TABLE "samples" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"impersonated_by" text,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "r2_cleanup_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"object_key" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" text NOT NULL,
	"last_error" text,
	"completed_at" text,
	"lease_token" text,
	"lease_expires_at" text,
	"created_at" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"username" text,
	"display_username" text,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"role" text,
	"banned" boolean DEFAULT false,
	"ban_reason" text,
	"ban_expires" timestamp with time zone,
	CONSTRAINT "user_username_unique" UNIQUE("username"),
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_category_links" ADD CONSTRAINT "article_category_links_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_category_links" ADD CONSTRAINT "article_category_links_category_id_article_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."article_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_product_links" ADD CONSTRAINT "article_product_links_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_product_links" ADD CONSTRAINT "article_product_links_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "article_categories_slug_idx" ON "article_categories" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "article_category_links_category_idx" ON "article_category_links" USING btree ("category_id","article_id");--> statement-breakpoint
CREATE INDEX "article_product_links_product_idx" ON "article_product_links" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "articles_slug_idx" ON "articles" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "articles_status_published_at_idx" ON "articles" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "articles_author_id_idx" ON "articles" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_translations_unique_idx" ON "catalog_translations" USING btree ("owner_type","owner_key","field_name","locale");--> statement-breakpoint
CREATE INDEX "customization_assets_expiry_idx" ON "customization_assets" USING btree ("ownership_type","expires_at","expiry_protected");--> statement-breakpoint
CREATE INDEX "customization_clipart_assets_category_idx" ON "customization_clipart_assets" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customization_design_revision_idx" ON "customization_design_revisions" USING btree ("design_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "customization_export_deterministic_idx" ON "customization_exports" USING btree ("design_revision_id","profile_revision","format");--> statement-breakpoint
CREATE UNIQUE INDEX "customization_template_revision_idx" ON "customization_template_revisions" USING btree ("template_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "customization_templates_product_idx" ON "customization_templates" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "misa_deletion_jobs_pending_idx" ON "misa_deletion_jobs" USING btree ("completed_at","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "misa_deletion_jobs_product_id_idx" ON "misa_deletion_jobs" USING btree ("misa_product_id");--> statement-breakpoint
CREATE INDEX "order_item_media_transfer_assets_transfer_idx" ON "order_item_media_transfer_assets" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "order_item_media_transfer_assets_source_asset_idx" ON "order_item_media_transfer_assets" USING btree ("source_asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "order_item_media_transfer_assets_target_idx" ON "order_item_media_transfer_assets" USING btree ("target_object_key");--> statement-breakpoint
CREATE UNIQUE INDEX "order_item_media_transfers_item_idx" ON "order_item_media_transfers" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_items_product_idx" ON "order_items" USING btree ("product_id","quantity");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_order_number_idx" ON "orders" USING btree ("order_number");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_idempotency_key_idx" ON "orders" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "orders_misa_retry_idx" ON "orders" USING btree ("misa_sync_status","misa_next_attempt_at");--> statement-breakpoint
CREATE INDEX "orders_created_at_idx" ON "orders" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "payment_transactions_trans_id_idx" ON "payment_transactions" USING btree ("trans_id");--> statement-breakpoint
CREATE INDEX "payment_transactions_order_idx" ON "payment_transactions" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "pricing_config_versions_kind_idx" ON "pricing_config_versions" USING btree ("kind","uploaded_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "pricing_config_versions_one_active_idx" ON "pricing_config_versions" USING btree ("kind") WHERE "pricing_config_versions"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "pricing_config_versions_one_pending_idx" ON "pricing_config_versions" USING btree ("kind") WHERE "pricing_config_versions"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "product_assets_owner_key_idx" ON "product_assets" USING btree ("owner_key");--> statement-breakpoint
CREATE INDEX "product_attributes_product_idx" ON "product_attributes" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_categories_handle_idx" ON "product_categories" USING btree ("handle");--> statement-breakpoint
CREATE INDEX "product_category_links_category_idx" ON "product_category_links" USING btree ("category_id","product_id");--> statement-breakpoint
CREATE INDEX "product_collection_links_collection_idx" ON "product_collection_links" USING btree ("collection_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_collections_handle_idx" ON "product_collections" USING btree ("handle");--> statement-breakpoint
CREATE UNIQUE INDEX "product_customizations_product_idx" ON "product_customizations" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_media_product_asset_idx" ON "product_media" USING btree ("product_id","asset_id");--> statement-breakpoint
CREATE INDEX "product_option_values_option_idx" ON "product_option_values" USING btree ("option_id");--> statement-breakpoint
CREATE INDEX "product_options_product_idx" ON "product_options" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variant_attributes_write_token_idx" ON "product_variant_attributes" USING btree ("write_token");--> statement-breakpoint
CREATE INDEX "product_variant_attributes_variant_idx" ON "product_variant_attributes" USING btree ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variant_media_variant_position_idx" ON "product_variant_media" USING btree ("variant_id","position");--> statement-breakpoint
CREATE INDEX "product_variant_option_values_option_value_idx" ON "product_variant_option_values" USING btree ("option_value_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_write_token_idx" ON "product_variants" USING btree ("write_token");--> statement-breakpoint
CREATE INDEX "product_variants_product_idx" ON "product_variants" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_handle_idx" ON "products" USING btree ("handle");--> statement-breakpoint
CREATE INDEX "products_published_id_idx" ON "products" USING btree ("id" DESC NULLS LAST) WHERE "products"."status" = 'published' and "products"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "r2_cleanup_jobs_pending_idx" ON "r2_cleanup_jobs" USING btree ("completed_at","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "r2_cleanup_jobs_object_key_idx" ON "r2_cleanup_jobs" USING btree ("object_key");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");