CREATE TABLE `property_trash` (
	`property_id` text PRIMARY KEY NOT NULL,
	`created_by` text NOT NULL,
	`deleted_at` text NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_property_trash_created` ON `property_trash` (`created_by`,`deleted_at`);
