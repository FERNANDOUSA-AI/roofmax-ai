ALTER TABLE `properties` ADD `scouted_at` text;
CREATE INDEX `idx_properties_created_scouted` ON `properties` (`created_by`,`scouted_at`);
