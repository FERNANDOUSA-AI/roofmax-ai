CREATE TABLE `pricing_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`waste_percent` real DEFAULT 15 NOT NULL,
	`material_per_square` real DEFAULT 185 NOT NULL,
	`labor_per_square` real DEFAULT 115 NOT NULL,
	`tear_off_per_square` real DEFAULT 65 NOT NULL,
	`steep_pitch_per_square` real DEFAULT 35 NOT NULL,
	`complex_roof_percent` real DEFAULT 8 NOT NULL,
	`accessories_allowance` real DEFAULT 1250 NOT NULL,
	`overhead_markup_percent` real DEFAULT 18 NOT NULL,
	`target_margin_percent` real DEFAULT 35 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `estimates` (
	`id` text PRIMARY KEY NOT NULL,
	`property_address` text NOT NULL,
	`customer_name` text NOT NULL,
	`customer_email` text,
	`customer_phone` text,
	`roofing_system` text NOT NULL,
	`scope_json` text NOT NULL,
	`measurement_json` text NOT NULL,
	`pricing_snapshot_json` text NOT NULL,
	`recommended_price` real NOT NULL,
	`final_selling_price` real NOT NULL,
	`notes` text,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `estimates_property_address_idx` ON `estimates` (`property_address`);
--> statement-breakpoint
CREATE INDEX `estimates_created_by_idx` ON `estimates` (`created_by`);
