/**
 * Versioned schema for a single member's encrypted CampKit database.
 *
 * Every table carries `member_id` and `household_id` so a query can never cross
 * an account or household boundary, even though one file holds all households
 * a member has opened on this device.
 */
export const SCHEMA_VERSION = 2;

export interface MigrationTarget {
  execute(sql: string): Promise<void>;
  getFirst<T>(sql: string): Promise<T | null>;
}

const INITIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS trips (
  trip_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  household_id TEXT NOT NULL,
  name TEXT NOT NULL,
  destination TEXT,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  snapshot_at TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  downloaded_at TEXT NOT NULL,
  PRIMARY KEY (member_id, household_id, trip_id)
);
CREATE TABLE IF NOT EXISTS packing_entries (
  member_id TEXT NOT NULL,
  household_id TEXT NOT NULL,
  trip_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  label TEXT NOT NULL,
  quantity INTEGER CHECK (quantity IS NULL OR quantity > 0),
  packed INTEGER NOT NULL CHECK (packed IN (0, 1)),
  version INTEGER NOT NULL CHECK (version >= 0),
  PRIMARY KEY (member_id, household_id, trip_id, entry_id)
);
CREATE TABLE IF NOT EXISTS operations (
  id TEXT NOT NULL PRIMARY KEY,
  member_id TEXT NOT NULL,
  household_id TEXT NOT NULL,
  trip_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  packed INTEGER NOT NULL CHECK (packed IN (0, 1)),
  base_version INTEGER NOT NULL CHECK (base_version >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'conflict', 'needs_attention')),
  created_at TEXT NOT NULL,
  error_code TEXT
);
CREATE INDEX IF NOT EXISTS operations_scope_status
  ON operations (member_id, household_id, status, created_at);
CREATE INDEX IF NOT EXISTS packing_entries_scope_trip
  ON packing_entries (member_id, household_id, trip_id, position);
`;

export const MIGRATIONS: readonly { version: number; sql: string }[] = [
  { version: 1, sql: INITIAL_SCHEMA },
  { version: 2, sql: `
CREATE TABLE IF NOT EXISTS bags (
  bag_id TEXT NOT NULL, member_id TEXT NOT NULL, household_id TEXT NOT NULL,
  name TEXT NOT NULL, trip_id TEXT, trip_name TEXT, trip_status TEXT,
  read_only INTEGER NOT NULL CHECK (read_only IN (0,1)), read_only_reason TEXT CHECK (read_only_reason IS NULL OR read_only_reason IN ('completed','cancelled')),
  entry_count INTEGER NOT NULL CHECK (entry_count >= 0), packed_count INTEGER NOT NULL CHECK (packed_count >= 0), packed_units INTEGER NOT NULL CHECK (packed_units >= 0),
  estimated_grams INTEGER NOT NULL CHECK (estimated_grams >= 0), confirmed_grams INTEGER NOT NULL CHECK (confirmed_grams >= 0), total_grams INTEGER NOT NULL CHECK (total_grams >= 0),
  snapshot_at TEXT NOT NULL, downloaded_at TEXT NOT NULL,
  PRIMARY KEY (member_id, household_id, bag_id)
);
CREATE TABLE IF NOT EXISTS bag_entries (
  member_id TEXT NOT NULL, household_id TEXT NOT NULL, bag_id TEXT NOT NULL, entry_id TEXT NOT NULL,
  gear_item_id TEXT NOT NULL, position INTEGER NOT NULL CHECK (position >= 0), name TEXT NOT NULL, category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0), packed INTEGER NOT NULL CHECK (packed IN (0,1)), version INTEGER NOT NULL CHECK (version > 0),
  weight_grams INTEGER CHECK (weight_grams IS NULL OR weight_grams >= 0), total_weight_grams INTEGER CHECK (total_weight_grams IS NULL OR total_weight_grams >= 0),
  verification_status TEXT NOT NULL CHECK (verification_status IN ('estimated','confirmed')),
  PRIMARY KEY (member_id, household_id, bag_id, entry_id), UNIQUE (member_id, household_id, bag_id, gear_item_id),
  FOREIGN KEY (member_id, household_id, bag_id) REFERENCES bags(member_id, household_id, bag_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS bag_entries_scope ON bag_entries (member_id, household_id, bag_id, position);
ALTER TABLE operations ADD COLUMN resource_type TEXT NOT NULL DEFAULT 'trip' CHECK (resource_type IN ('trip','bag'));
` },
];

function readVersion(value: unknown): number {
  const version = value as { user_version?: unknown } | null;
  const raw = version?.user_version ?? 0;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    throw new Error('Account database has an invalid schema version');
  }
  return raw;
}

/**
 * Applies pending migrations in order. Fails closed instead of touching a
 * database written by a newer build, which could destroy data the app cannot read.
 */
export async function migrateDatabase(target: MigrationTarget): Promise<void> {
  const current = readVersion(await target.getFirst<{ user_version: number }>('PRAGMA user_version'));
  if (current > SCHEMA_VERSION) {
    throw new Error(`Account database schema version ${current} is newer than this app supports (${SCHEMA_VERSION})`);
  }
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    await target.execute(migration.sql);
    // PRAGMA values cannot be bound; versions come from this module's constants.
    await target.execute(`PRAGMA user_version = ${migration.version}`);
  }
}
