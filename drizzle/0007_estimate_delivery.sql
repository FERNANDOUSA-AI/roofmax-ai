ALTER TABLE `estimates` ADD `email_sent_at` text;
--> statement-breakpoint
ALTER TABLE `estimates` ADD `text_sent_at` text;
--> statement-breakpoint
ALTER TABLE `estimates` ADD `door_drop_status` text DEFAULT 'NOT_NEEDED' NOT NULL;
--> statement-breakpoint
ALTER TABLE `estimates` ADD `door_drop_updated_at` text;
