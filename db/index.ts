import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}

let crmReady: Promise<void> | null = null;

export function ensureCrmSchema() {
  if (crmReady) return crmReady;
  crmReady = (async () => {
    const d1 = env.DB;
    if (!d1) throw new Error("Database unavailable.");
    const statements = [
      `CREATE TABLE IF NOT EXISTS customers (id text PRIMARY KEY NOT NULL, display_name text NOT NULL, first_name text, last_name text, secondary_owner_name text, company_name text, owner_entity_type text DEFAULT 'Unknown' NOT NULL, primary_phone text, primary_email text, mailing_address text, mailing_city text, mailing_state text, mailing_zip text, normalized_name text NOT NULL, normalized_company text, normalized_mailing_address text, source text DEFAULT 'MANUAL' NOT NULL, external_source_id text, date_first_pulled text, date_last_refreshed text, notes text, created_by text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS idx_customers_created_name ON customers (created_by, normalized_name)`,
      `CREATE INDEX IF NOT EXISTS idx_customers_created_company_mail ON customers (created_by, normalized_company, normalized_mailing_address)`,
      `CREATE INDEX IF NOT EXISTS idx_customers_created_source ON customers (created_by, external_source_id)`,
      `CREATE TABLE IF NOT EXISTS customer_phones (id text PRIMARY KEY NOT NULL, customer_id text NOT NULL, phone text NOT NULL, normalized_phone text NOT NULL, phone_type text, carrier text, is_primary integer DEFAULT false NOT NULL, dnc_flag integer, tcpa_flag integer, created_at text NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE cascade)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_phones_customer_phone ON customer_phones (customer_id, normalized_phone)`,
      `CREATE INDEX IF NOT EXISTS idx_customer_phones_normalized ON customer_phones (normalized_phone)`,
      `CREATE TABLE IF NOT EXISTS customer_emails (id text PRIMARY KEY NOT NULL, customer_id text NOT NULL, email text NOT NULL, normalized_email text NOT NULL, is_primary integer DEFAULT false NOT NULL, created_at text NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE cascade)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_emails_customer_email ON customer_emails (customer_id, normalized_email)`,
      `CREATE INDEX IF NOT EXISTS idx_customer_emails_normalized ON customer_emails (normalized_email)`,
      `CREATE TABLE IF NOT EXISTS properties (id text PRIMARY KEY NOT NULL, customer_id text, property_address text NOT NULL, normalized_address text NOT NULL, city text, state text, zip text, latitude real, longitude real, google_place_id text, property_mailing_owner_name text, property_category text DEFAULT 'Residential' NOT NULL, commercial_scope text DEFAULT 'Single Property' NOT NULL, ownership_classification text DEFAULT 'Unknown' NOT NULL, roofing_opportunity text DEFAULT 'Unknown' NOT NULL, financing_sales_type text DEFAULT 'Unknown' NOT NULL, lead_status text DEFAULT 'New' NOT NULL, measured_roof_sq_ft real, roofing_squares real, waste_percentage real, measurement_source text, imagery_quality text, imagery_processed_date text, estimate_amount real, date_analyzed text, date_homeowner_pulled text, scouted_at text, notes text, deleted_at text, created_by text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE set null)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_properties_created_address ON properties (created_by, normalized_address)`,
      `CREATE INDEX IF NOT EXISTS idx_properties_created_place ON properties (created_by, google_place_id)`,
      `CREATE INDEX IF NOT EXISTS idx_properties_customer ON properties (customer_id)`,
      `CREATE INDEX IF NOT EXISTS idx_properties_classifications ON properties (created_by, ownership_classification, roofing_opportunity)`,
      `CREATE TABLE IF NOT EXISTS activities (id text PRIMARY KEY NOT NULL, customer_id text, property_id text, estimate_id text, activity_type text NOT NULL, description text NOT NULL, metadata_json text, created_by text NOT NULL, created_at text NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE cascade, FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE cascade)`,
      `CREATE INDEX IF NOT EXISTS idx_activities_property_created ON activities (property_id, created_at)`,
      `CREATE INDEX IF NOT EXISTS idx_activities_customer_created ON activities (customer_id, created_at)`,
      `CREATE TABLE IF NOT EXISTS property_trash (property_id text PRIMARY KEY NOT NULL, created_by text NOT NULL, deleted_at text NOT NULL, FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE cascade)`,
      `CREATE INDEX IF NOT EXISTS idx_property_trash_created ON property_trash (created_by, deleted_at)`,
      `CREATE TABLE IF NOT EXISTS property_photos (id text PRIMARY KEY NOT NULL, property_id text NOT NULL, customer_id text, slot text NOT NULL, item_key text, item_label text, elevation text, severity text, content_type text DEFAULT 'image/jpeg' NOT NULL, byte_size integer NOT NULL, width integer, height integer, components integer, image_blob blob NOT NULL, created_by text NOT NULL, created_at text NOT NULL, FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE cascade)`,
      `CREATE INDEX IF NOT EXISTS idx_property_photos_property ON property_photos (property_id, created_at)`,
    ];
    for (let index = 0; index < statements.length; index++) {
      try { await d1.prepare(statements[index]).run(); }
      catch { throw new Error(`CRM schema initialization failed at step ${index + 1}.`); }
    }
    const customerInfo = await d1.prepare("PRAGMA table_info(customers)").all<{ name: string }>();
    const customerColumns = new Set((customerInfo.results || []).map(column => column.name));
    if (!customerColumns.has("secondary_owner_name")) await d1.prepare("ALTER TABLE customers ADD secondary_owner_name text").run();
    if (!customerColumns.has("deleted_at")) await d1.prepare("ALTER TABLE customers ADD deleted_at text").run();
    for (const col of ["damage_types", "damage_notes", "insurance_claim_number", "insurance_policy_number", "insurance_adjuster_name", "insurance_adjuster_phone", "insurance_adjuster_email", "insurance_notes", "lifecycle_status", "converted_at", "record_notes_json", "insurance_company_name", "insurance_company_address", "insurance_company_phone", "insurance_claims_phone", "insurance_claims_email", "insurance_claim_status", "insurance_date_of_loss", "insurance_storm_type", "insurance_adjuster_meeting_at", "insurance_policy_type"]) {
      if (!customerColumns.has(col)) {
        try {
          await d1.prepare(`ALTER TABLE customers ADD ${col} text`).run();
        } catch (e) {
          const pr = await d1.prepare("PRAGMA table_info(customers)").all();
          if (!(pr.results as Array<{ name: string }>).some(c => c.name === col)) throw e;
        }
      }
    }
    await d1.prepare("CREATE INDEX IF NOT EXISTS idx_customers_created_deleted ON customers (created_by, deleted_at)").run();
    const propertyInfo = await d1.prepare("PRAGMA table_info(properties)").all<{ name: string }>();
    const propertyColumns = new Set((propertyInfo.results || []).map(column => column.name));
    if (!propertyColumns.has("deleted_at")) await d1.prepare("ALTER TABLE properties ADD deleted_at text").run();
    if (!propertyColumns.has("scouted_at")) await d1.prepare("ALTER TABLE properties ADD scouted_at text").run();
    if (!propertyColumns.has("property_category")) await d1.prepare("ALTER TABLE properties ADD property_category text DEFAULT 'Residential' NOT NULL").run();
    if (!propertyColumns.has("commercial_scope")) await d1.prepare("ALTER TABLE properties ADD commercial_scope text DEFAULT 'Single Property' NOT NULL").run();
    if (!propertyColumns.has("map_roof_bounds_json")) await d1.prepare("ALTER TABLE properties ADD map_roof_bounds_json text").run();
    if (!propertyColumns.has("roof_area_meters_2")) await d1.prepare("ALTER TABLE properties ADD roof_area_meters_2 real").run();
    if (!propertyColumns.has("material_squares")) await d1.prepare("ALTER TABLE properties ADD material_squares real").run();
    if (!propertyColumns.has("pitch_degrees")) await d1.prepare("ALTER TABLE properties ADD pitch_degrees real").run();
    if (!propertyColumns.has("pitch_ratio")) await d1.prepare("ALTER TABLE properties ADD pitch_ratio text").run();
    if (!propertyColumns.has("roof_type")) await d1.prepare("ALTER TABLE properties ADD roof_type text DEFAULT 'Unknown'").run();
    if (!propertyColumns.has("roof_shape")) await d1.prepare("ALTER TABLE properties ADD roof_shape text").run();
    if (!propertyColumns.has("damage_report_json")) await d1.prepare("ALTER TABLE properties ADD damage_report_json text").run();
    if (!propertyColumns.has("tear_off_layers")) await d1.prepare("ALTER TABLE properties ADD tear_off_layers text").run();
    if (!propertyColumns.has("decking_type")) await d1.prepare("ALTER TABLE properties ADD decking_type text").run();
    if (!propertyColumns.has("decking_condition")) await d1.prepare("ALTER TABLE properties ADD decking_condition text").run();
    if (!propertyColumns.has("decking_sheets_needed")) await d1.prepare("ALTER TABLE properties ADD decking_sheets_needed integer").run();
    if (!propertyColumns.has("pipe_boots_15")) await d1.prepare("ALTER TABLE properties ADD pipe_boots_15 integer").run();
    if (!propertyColumns.has("pipe_boots_2")) await d1.prepare("ALTER TABLE properties ADD pipe_boots_2 integer").run();
    if (!propertyColumns.has("pipe_boots_3")) await d1.prepare("ALTER TABLE properties ADD pipe_boots_3 integer").run();
    if (!propertyColumns.has("pipe_boots_4")) await d1.prepare("ALTER TABLE properties ADD pipe_boots_4 integer").run();
    if (!propertyColumns.has("porch_exposed_decking")) await d1.prepare("ALTER TABLE properties ADD porch_exposed_decking integer").run();
    if (!propertyColumns.has("sunroom_exposed_decking")) await d1.prepare("ALTER TABLE properties ADD sunroom_exposed_decking integer").run();
    if (!propertyColumns.has("exposed_decking_sqft")) await d1.prepare("ALTER TABLE properties ADD exposed_decking_sqft real").run();
    if (!propertyColumns.has("exposed_decking_material")) await d1.prepare("ALTER TABLE properties ADD exposed_decking_material text").run();
    if (!propertyColumns.has("chimney_present")) await d1.prepare("ALTER TABLE properties ADD chimney_present integer").run();
    if (!propertyColumns.has("chimney_material")) await d1.prepare("ALTER TABLE properties ADD chimney_material text").run();
    if (!propertyColumns.has("chimney_flashing_scope")) await d1.prepare("ALTER TABLE properties ADD chimney_flashing_scope text").run();
    if (!propertyColumns.has("chimney_cricket")) await d1.prepare("ALTER TABLE properties ADD chimney_cricket text").run();
    if (!propertyColumns.has("leak_present")) await d1.prepare("ALTER TABLE properties ADD leak_present integer").run();
    if (!propertyColumns.has("leak_locations_json")) await d1.prepare("ALTER TABLE properties ADD leak_locations_json text").run();
    if (!propertyColumns.has("leak_status")) await d1.prepare("ALTER TABLE properties ADD leak_status text").run();
    if (!propertyColumns.has("leak_severity")) await d1.prepare("ALTER TABLE properties ADD leak_severity text").run();
    if (!propertyColumns.has("ventilation_json")) await d1.prepare("ALTER TABLE properties ADD ventilation_json text").run();
    if (!propertyColumns.has("skylights_count")) await d1.prepare("ALTER TABLE properties ADD skylights_count integer").run();
    if (!propertyColumns.has("skylights_action")) await d1.prepare("ALTER TABLE properties ADD skylights_action text").run();
    if (!propertyColumns.has("gutters_size")) await d1.prepare("ALTER TABLE properties ADD gutters_size text").run();
    if (!propertyColumns.has("gutters_condition")) await d1.prepare("ALTER TABLE properties ADD gutters_condition text").run();
    if (!propertyColumns.has("gutter_guards")) await d1.prepare("ALTER TABLE properties ADD gutter_guards text").run();
    if (!propertyColumns.has("valley_type")) await d1.prepare("ALTER TABLE properties ADD valley_type text").run();
    if (!propertyColumns.has("drip_edge_present")) await d1.prepare("ALTER TABLE properties ADD drip_edge_present integer").run();
    if (!propertyColumns.has("drip_edge_color")) await d1.prepare("ALTER TABLE properties ADD drip_edge_color text").run();
    if (!propertyColumns.has("stories")) await d1.prepare("ALTER TABLE properties ADD stories text").run();
    if (!propertyColumns.has("hoa_restrictions")) await d1.prepare("ALTER TABLE properties ADD hoa_restrictions integer").run();
    if (!propertyColumns.has("hoa_note")) await d1.prepare("ALTER TABLE properties ADD hoa_note text").run();
    if (!propertyColumns.has("access_notes")) await d1.prepare("ALTER TABLE properties ADD access_notes text").run();
    if (!propertyColumns.has("access_flags_json")) await d1.prepare("ALTER TABLE properties ADD access_flags_json text").run();
    if (!propertyColumns.has("measurement_status")) await d1.prepare("ALTER TABLE properties ADD measurement_status text DEFAULT 'COMPLETE'").run();
    if (!propertyColumns.has("geometry_status")) await d1.prepare("ALTER TABLE properties ADD geometry_status text DEFAULT 'NOT_REQUESTED'").run();
    if (!propertyColumns.has("measurement_confidence_percent")) await d1.prepare("ALTER TABLE properties ADD measurement_confidence_percent real").run();
    if (!propertyColumns.has("measurement_confidence_label")) await d1.prepare("ALTER TABLE properties ADD measurement_confidence_label text").run();
    if (!propertyColumns.has("measurement_confidence_reasons")) await d1.prepare("ALTER TABLE properties ADD measurement_confidence_reasons text").run();
    if (!propertyColumns.has("measurement_details_json")) await d1.prepare("ALTER TABLE properties ADD measurement_details_json text").run();
    if (!propertyColumns.has("building_insights_json")) await d1.prepare("ALTER TABLE properties ADD building_insights_json text").run();
    if (!propertyColumns.has("building_insights_keys_json")) await d1.prepare("ALTER TABLE properties ADD building_insights_keys_json text").run();
    await d1.prepare("CREATE INDEX IF NOT EXISTS idx_properties_created_deleted ON properties (created_by, deleted_at)").run();
    await d1.prepare("CREATE INDEX IF NOT EXISTS idx_properties_created_scouted ON properties (created_by, scouted_at)").run();
    if (!customerColumns.has("insurance_deductible")) await d1.prepare("ALTER TABLE customers ADD insurance_deductible real").run();
    if (!customerColumns.has("insurance_scope_received")) await d1.prepare("ALTER TABLE customers ADD insurance_scope_received integer").run();
    if (!customerColumns.has("insurance_scope_received_date")) await d1.prepare("ALTER TABLE customers ADD insurance_scope_received_date text").run();
    if (!customerColumns.has("insurance_rcv_total")) await d1.prepare("ALTER TABLE customers ADD insurance_rcv_total real").run();
    if (!customerColumns.has("insurance_acv_paid")) await d1.prepare("ALTER TABLE customers ADD insurance_acv_paid real").run();
    if (!customerColumns.has("insurance_depreciation")) await d1.prepare("ALTER TABLE customers ADD insurance_depreciation real").run();
    if (!customerColumns.has("insurance_depreciation_recoverable")) await d1.prepare("ALTER TABLE customers ADD insurance_depreciation_recoverable integer").run();
    if (!customerColumns.has("insurance_supplement_needed")) await d1.prepare("ALTER TABLE customers ADD insurance_supplement_needed integer").run();
    if (!customerColumns.has("insurance_mortgage_on_check")) await d1.prepare("ALTER TABLE customers ADD insurance_mortgage_on_check integer").run();
    if (!customerColumns.has("insurance_mortgage_name")) await d1.prepare("ALTER TABLE customers ADD insurance_mortgage_name text").run();
    if (propertyColumns.has("canvass_service")) {
        await d1.prepare("UPDATE properties SET roofing_opportunity = CASE canvass_service WHEN 're-roof' THEN 'Full Roof Replacement' WHEN 'repair' THEN 'Repair' WHEN 'clean' THEN 'Clean / Maintenance' WHEN 'no-need' THEN 'No Need' END WHERE canvass_service IN ('re-roof','repair','clean','no-need') AND (roofing_opportunity IS NULL OR roofing_opportunity = 'Unknown')").run();
    }
  })().catch(error => { crmReady = null; throw error; });
  return crmReady;
}

let estimateCrmReady: Promise<void> | null = null;
export function ensureEstimateCrmSchema() {
  if (estimateCrmReady) return estimateCrmReady;
  estimateCrmReady = (async () => {
    await ensureCrmSchema();
    const d1 = env.DB;
    const info = await d1.prepare("PRAGMA table_info(estimates)").all<{ name: string }>();
    const columns = new Set((info.results || []).map(column => column.name));
    if (!columns.has("property_id")) await d1.prepare("ALTER TABLE estimates ADD property_id text").run();
    if (!columns.has("customer_id")) await d1.prepare("ALTER TABLE estimates ADD customer_id text").run();
    if (!columns.has("attention_name")) await d1.prepare("ALTER TABLE estimates ADD attention_name text").run();
    if (!columns.has("email_sent_at")) await d1.prepare("ALTER TABLE estimates ADD email_sent_at text").run();
    if (!columns.has("text_sent_at")) await d1.prepare("ALTER TABLE estimates ADD text_sent_at text").run();
    if (!columns.has("door_drop_status")) await d1.prepare("ALTER TABLE estimates ADD door_drop_status text DEFAULT 'NOT_NEEDED' NOT NULL").run();
    if (!columns.has("door_drop_updated_at")) await d1.prepare("ALTER TABLE estimates ADD door_drop_updated_at text").run();
    await d1.batch([
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_estimates_property_id ON estimates (property_id)"),
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_estimates_customer_id ON estimates (customer_id)"),
    ]);
  })().catch(error => { estimateCrmReady = null; throw error; });
  return estimateCrmReady;
}

let canvassReady: Promise<void> | null = null;
export function ensureCanvassSchema() {
  if (canvassReady) return canvassReady;
  canvassReady = (async () => {
    await ensureCrmSchema();
    const d1 = env.DB;
    const info = await d1.prepare("PRAGMA table_info(properties)").all<{ name: string }>();
    const columns = new Set((info.results || []).map(column => column.name));
    const recordColumns = {
      records_building_size_sqft: "REAL",
      records_stories: "INTEGER",
      records_has_garage: "INTEGER",
      records_source: "TEXT",
      records_pulled_at: "TEXT",
      records_tier: "TEXT",
      records_footprint_sqft: "REAL",
    };
    if (!columns.has("canvass_service")) await d1.prepare("ALTER TABLE properties ADD canvass_service text").run();
    for (const [name, type] of Object.entries(recordColumns)) {
      if (!columns.has(name)) await d1.prepare(`ALTER TABLE properties ADD ${name} ${type}`).run();
    }
  })().catch(error => { canvassReady = null; throw error; });
  return canvassReady;
}

let tasksReady: Promise<void> | null = null;
export function ensureTasksSchema() {
  if (tasksReady) return tasksReady;
  tasksReady = (async () => {
    await ensureCrmSchema();
    const d1 = env.DB;
    await d1.batch([
      d1.prepare("CREATE TABLE IF NOT EXISTS tasks (id text PRIMARY KEY NOT NULL, customer_id text, property_id text, title text NOT NULL, notes text, due_at text, priority text DEFAULT 'Normal' NOT NULL, status text DEFAULT 'Open' NOT NULL, reminder_at text, completed_at text, created_by text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE set null, FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE set null)"),
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_tasks_created_status_due ON tasks (created_by, status, due_at)"),
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_tasks_customer ON tasks (customer_id)"),
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_tasks_property ON tasks (property_id)"),
    ]);
    await d1.prepare("PRAGMA optimize").run();
  })().catch(error => { tasksReady = null; throw error; });
  return tasksReady;
}

let multiBuildingReady: Promise<void> | null = null;
export function ensureMultiBuildingSchema() {
  if (multiBuildingReady) return multiBuildingReady;
  multiBuildingReady = (async () => {
    await ensureEstimateCrmSchema();
    const d1 = env.DB;
    await d1.batch([
      d1.prepare("CREATE TABLE IF NOT EXISTS multi_building_projects (id text PRIMARY KEY NOT NULL, name text NOT NULL, main_address text NOT NULL, property_type text DEFAULT 'Apartment Complex' NOT NULL, company_name text, contact_name text, contact_phone text, contact_email text, status text DEFAULT 'Scouting' NOT NULL, notes text, created_by text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL)"),
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_multi_projects_created_status ON multi_building_projects (created_by, status)"),
      d1.prepare("CREATE TABLE IF NOT EXISTS multi_building_structures (id text PRIMARY KEY NOT NULL, project_id text NOT NULL, label text NOT NULL, address text NOT NULL, normalized_address text NOT NULL, roofing_system text DEFAULT 'Lifetime Architectural Shingles' NOT NULL, measurement_json text NOT NULL, measured_roof_sq_ft real NOT NULL, roofing_squares real NOT NULL, recommended_price real NOT NULL, final_selling_price real NOT NULL, included integer DEFAULT true NOT NULL, sort_order integer DEFAULT 0 NOT NULL, created_by text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, FOREIGN KEY (project_id) REFERENCES multi_building_projects(id) ON DELETE cascade)"),
      d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_multi_structures_project_address ON multi_building_structures (project_id, normalized_address)"),
      d1.prepare("CREATE INDEX IF NOT EXISTS idx_multi_structures_project_sort ON multi_building_structures (project_id, sort_order)"),
    ]);
    await d1.prepare("PRAGMA optimize").run();
  })().catch(error => { multiBuildingReady = null; throw error; });
  return multiBuildingReady;
}
