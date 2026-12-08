ALTER TABLE properties ADD COLUMN property_category text DEFAULT 'Residential' NOT NULL;
ALTER TABLE properties ADD COLUMN commercial_scope text DEFAULT 'Single Property' NOT NULL;
