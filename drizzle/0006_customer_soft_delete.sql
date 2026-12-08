ALTER TABLE `customers` ADD `deleted_at` text;
CREATE INDEX `idx_customers_created_deleted` ON `customers` (`created_by`,`deleted_at`);
