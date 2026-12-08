CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text,
	`property_id` text,
	`title` text NOT NULL,
	`notes` text,
	`due_at` text,
	`priority` text DEFAULT 'Normal' NOT NULL,
	`status` text DEFAULT 'Open' NOT NULL,
	`reminder_at` text,
	`completed_at` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_tasks_created_status_due` ON `tasks` (`created_by`,`status`,`due_at`);
--> statement-breakpoint
CREATE INDEX `idx_tasks_customer` ON `tasks` (`customer_id`);
--> statement-breakpoint
CREATE INDEX `idx_tasks_property` ON `tasks` (`property_id`);
