CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`first_name` text,
	`last_name` text,
	`company_name` text,
	`owner_entity_type` text DEFAULT 'Unknown' NOT NULL,
	`primary_phone` text,
	`primary_email` text,
	`mailing_address` text,
	`mailing_city` text,
	`mailing_state` text,
	`mailing_zip` text,
	`normalized_name` text NOT NULL,
	`normalized_company` text,
	`normalized_mailing_address` text,
	`source` text DEFAULT 'MANUAL' NOT NULL,
	`external_source_id` text,
	`date_first_pulled` text,
	`date_last_refreshed` text,
	`notes` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_customers_created_name` ON `customers` (`created_by`,`normalized_name`);
--> statement-breakpoint
CREATE INDEX `idx_customers_created_company_mail` ON `customers` (`created_by`,`normalized_company`,`normalized_mailing_address`);
--> statement-breakpoint
CREATE INDEX `idx_customers_created_source` ON `customers` (`created_by`,`external_source_id`);
--> statement-breakpoint
CREATE TABLE `customer_phones` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`phone` text NOT NULL,
	`normalized_phone` text NOT NULL,
	`phone_type` text,
	`carrier` text,
	`is_primary` integer DEFAULT false NOT NULL,
	`dnc_flag` integer,
	`tcpa_flag` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_customer_phones_customer_phone` ON `customer_phones` (`customer_id`,`normalized_phone`);
--> statement-breakpoint
CREATE INDEX `idx_customer_phones_normalized` ON `customer_phones` (`normalized_phone`);
--> statement-breakpoint
CREATE TABLE `customer_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`email` text NOT NULL,
	`normalized_email` text NOT NULL,
	`is_primary` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_customer_emails_customer_email` ON `customer_emails` (`customer_id`,`normalized_email`);
--> statement-breakpoint
CREATE INDEX `idx_customer_emails_normalized` ON `customer_emails` (`normalized_email`);
--> statement-breakpoint
CREATE TABLE `properties` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text,
	`property_address` text NOT NULL,
	`normalized_address` text NOT NULL,
	`city` text,
	`state` text,
	`zip` text,
	`latitude` real,
	`longitude` real,
	`google_place_id` text,
	`property_mailing_owner_name` text,
	`ownership_classification` text DEFAULT 'Unknown' NOT NULL,
	`roofing_opportunity` text DEFAULT 'Unknown' NOT NULL,
	`financing_sales_type` text DEFAULT 'Unknown' NOT NULL,
	`lead_status` text DEFAULT 'New' NOT NULL,
	`measured_roof_sq_ft` real,
	`roofing_squares` real,
	`waste_percentage` real,
	`measurement_source` text,
	`imagery_quality` text,
	`imagery_processed_date` text,
	`estimate_amount` real,
	`date_analyzed` text,
	`date_homeowner_pulled` text,
	`notes` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_properties_created_address` ON `properties` (`created_by`,`normalized_address`);
--> statement-breakpoint
CREATE INDEX `idx_properties_created_place` ON `properties` (`created_by`,`google_place_id`);
--> statement-breakpoint
CREATE INDEX `idx_properties_customer` ON `properties` (`customer_id`);
--> statement-breakpoint
CREATE INDEX `idx_properties_classifications` ON `properties` (`created_by`,`ownership_classification`,`roofing_opportunity`);
--> statement-breakpoint
CREATE TABLE `activities` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text,
	`property_id` text,
	`estimate_id` text,
	`activity_type` text NOT NULL,
	`description` text NOT NULL,
	`metadata_json` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_activities_property_created` ON `activities` (`property_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_activities_customer_created` ON `activities` (`customer_id`,`created_at`);
--> statement-breakpoint
ALTER TABLE `estimates` ADD `property_id` text;
--> statement-breakpoint
ALTER TABLE `estimates` ADD `customer_id` text;
--> statement-breakpoint
ALTER TABLE `estimates` ADD `attention_name` text;
--> statement-breakpoint
CREATE INDEX `idx_estimates_property_id` ON `estimates` (`property_id`);
--> statement-breakpoint
CREATE INDEX `idx_estimates_customer_id` ON `estimates` (`customer_id`);
--> statement-breakpoint
PRAGMA optimize;
