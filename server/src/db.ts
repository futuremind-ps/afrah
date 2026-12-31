import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Every tenant-owned table carries venue_id and every query in app.ts is scoped by it.
const MIGRATIONS: string[] = [`
CREATE TABLE venues (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'ILS', description TEXT NOT NULL DEFAULT '',
  weekend_days TEXT NOT NULL DEFAULT '5,6', weekend_pct INTEGER NOT NULL DEFAULT 125,
  peak_months TEXT NOT NULL DEFAULT '6,7,8,9', peak_pct INTEGER NOT NULL DEFAULT 130,
  low_months TEXT NOT NULL DEFAULT '1,2', low_pct INTEGER NOT NULL DEFAULT 85,
  deposit_pct INTEGER NOT NULL DEFAULT 30,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE halls (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, capacity INTEGER NOT NULL DEFAULT 200, min_guests INTEGER NOT NULL DEFAULT 0,
  base_price_minor INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, search_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, price_minor INTEGER NOT NULL DEFAULT 0,
  included_guests INTEGER NOT NULL DEFAULT 0, per_guest_minor INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '', includes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, search_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE addons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, price_minor INTEGER NOT NULL DEFAULT 0,
  per_guest INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (venue_id, phone)
);
CREATE TABLE bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  code TEXT NOT NULL, hall_id INTEGER NOT NULL REFERENCES halls(id),
  package_id INTEGER REFERENCES packages(id), client_id INTEGER NOT NULL REFERENCES clients(id),
  event_type TEXT NOT NULL DEFAULT 'زفاف', date TEXT NOT NULL,
  slot TEXT NOT NULL DEFAULT 'evening', start_time TEXT NOT NULL DEFAULT '19:00',
  guests INTEGER NOT NULL DEFAULT 100, layout TEXT NOT NULL DEFAULT 'banquet',
  status TEXT NOT NULL DEFAULT 'tentative',
  hall_minor INTEGER NOT NULL DEFAULT 0, package_minor INTEGER NOT NULL DEFAULT 0,
  per_guest_minor INTEGER NOT NULL DEFAULT 0, addons_minor INTEGER NOT NULL DEFAULT 0,
  subtotal_minor INTEGER NOT NULL DEFAULT 0, discount_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0,
  weekend_pct INTEGER NOT NULL DEFAULT 100, season TEXT NOT NULL DEFAULT 'regular',
  season_pct INTEGER NOT NULL DEFAULT 100,
  notes TEXT NOT NULL DEFAULT '', cancel_reason TEXT NOT NULL DEFAULT '',
  refund_minor INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (venue_id, code)
);
CREATE TABLE booking_addons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  booking_id INTEGER NOT NULL REFERENCES bookings(id), addon_id INTEGER REFERENCES addons(id),
  name TEXT NOT NULL, price_minor INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL DEFAULT 1,
  per_guest INTEGER NOT NULL DEFAULT 0, total_minor INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE installments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  booking_id INTEGER NOT NULL REFERENCES bookings(id), seq INTEGER NOT NULL,
  label TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL,
  amount_minor INTEGER NOT NULL, paid_minor INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  booking_id INTEGER NOT NULL REFERENCES bookings(id), client_id INTEGER NOT NULL REFERENCES clients(id),
  amount_minor INTEGER NOT NULL, method TEXT NOT NULL DEFAULT 'cash',
  receipt_code TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  paid_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (venue_id, receipt_code)
);
CREATE TABLE vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', price_minor INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE booking_vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  booking_id INTEGER NOT NULL REFERENCES bookings(id), vendor_id INTEGER NOT NULL REFERENCES vendors(id),
  role TEXT NOT NULL DEFAULT '', arrival_time TEXT NOT NULL DEFAULT '',
  cost_minor INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
  UNIQUE (venue_id, booking_id, vendor_id)
);
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  booking_id INTEGER NOT NULL REFERENCES bookings(id), title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL, due_time TEXT NOT NULL DEFAULT '10:00',
  done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
  date TEXT, slot TEXT NOT NULL DEFAULT 'evening', guests INTEGER NOT NULL DEFAULT 0,
  hall_id INTEGER REFERENCES halls(id), message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL REFERENCES venues(id),
  channel TEXT NOT NULL DEFAULT 'log', recipient TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'logged', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, venue_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_halls_venue ON halls(venue_id);
CREATE INDEX idx_clients_venue ON clients(venue_id);
CREATE INDEX idx_bookings_venue ON bookings(venue_id, date, hall_id, status);
CREATE INDEX idx_installments_venue ON installments(venue_id, booking_id, due_date);
CREATE INDEX idx_payments_venue ON payments(venue_id, booking_id);
CREATE INDEX idx_tasks_venue ON tasks(venue_id, booking_id, due_date);
CREATE INDEX idx_inquiries_venue ON inquiries(venue_id, status);
`];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number };
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version > row.v) {
      db.exec('BEGIN');
      try { db.exec(sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(version); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  });
  return db;
}
