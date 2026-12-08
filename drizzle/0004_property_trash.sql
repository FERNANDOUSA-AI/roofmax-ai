ALTER TABLE `properties` ADD `deleted_at` text;
--> statement-breakpoint
CREATE INDEX `idx_properties_created_deleted` ON `properties` (`created_by`,`deleted_at`);
