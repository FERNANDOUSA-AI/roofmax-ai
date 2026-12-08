CREATE TABLE `multi_building_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`main_address` text NOT NULL,
	`property_type` text DEFAULT 'Apartment Complex' NOT NULL,
	`company_name` text,
	`contact_name` text,
	`contact_phone` text,
	`contact_email` text,
	`status` text DEFAULT 'Scouting' NOT NULL,
	`notes` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
CREATE INDEX `idx_multi_projects_created_status` ON `multi_building_projects` (`created_by`,`status`);
CREATE TABLE `multi_building_structures` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`label` text NOT NULL,
	`address` text NOT NULL,
	`normalized_address` text NOT NULL,
	`roofing_system` text DEFAULT 'Lifetime Architectural Shingles' NOT NULL,
	`measurement_json` text NOT NULL,
	`measured_roof_sq_ft` real NOT NULL,
	`roofing_squares` real NOT NULL,
	`recommended_price` real NOT NULL,
	`final_selling_price` real NOT NULL,
	`included` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `multi_building_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `idx_multi_structures_project_address` ON `multi_building_structures` (`project_id`,`normalized_address`);
CREATE INDEX `idx_multi_structures_project_sort` ON `multi_building_structures` (`project_id`,`sort_order`);
PRAGMA optimize;
