import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.js';
import {
  BOOKING_STATUS_AR, SLOT_AR, addDays, bookingCode, buildCsv, canTransition, capacityCheck,
  depositSchedule, diffDays, findConflict, freeSlots, generateTimeline, installmentStatus,
  isDate, isLayout, isSlot, isValidPhone, isValidSlug, layoutCapacity, moneyAr, normalizeArabic,
  normalizePhone, quoteBooking, refundQuote, revenueSummary, searchKey, staffNeeded,
  tablesNeeded, todayISO, vendorRunSheet,
  type BookingLike, type BookingStatus, type Layout, type PricingPolicy, type Slot,
} from './domain.js';

type Row = Record<string, unknown>;
const num = (v: unknown, d = 0): number => (Number.isFinite(Number(v)) ? Number(v) : d);
const int = (v: unknown, d = 0): number => Math.trunc(num(v, d));
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v.trim() : d);
const intList = (v: unknown, d: number[]): number[] => {
  if (Array.isArray(v)) return v.map((x) => int(x, -1)).filter((x) => x >= 0);
  if (typeof v === 'string' && v.trim()) return v.split(',').map((x) => int(x.trim(), -1)).filter((x) => x >= 0);
  return d;
};

declare global { namespace Express { interface Request { auth?: TokenPayload } } }

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const one = (sql: string, ...p: unknown[]): Row | undefined =>
    db.prepare(sql).get(...(p as never[])) as Row | undefined;
  const all = (sql: string, ...p: unknown[]): Row[] =>
    db.prepare(sql).all(...(p as never[])) as Row[];
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  // Notification channel abstraction: log-only by default. A WhatsApp Business /
  // SMS provider can implement this same shape later; Afrah never claims a
  // message was sent when it was only logged.
  const notify = (venueId: number, template: string, recipient: string, body: string) =>
    run('INSERT INTO notifications (venue_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)',
      venueId, 'log', recipient, template, body, 'logged');
  const audit = (venueId: number, userId: number | null, action: string, entity = '', entityId: number | null = null, detail = '') =>
    run('INSERT INTO audit_log (venue_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)',
      venueId, userId, action, entity, entityId, detail);

  const venueOf = (venueId: number): Row => one('SELECT * FROM venues WHERE id=?', venueId) ?? {};
  const policyOf = (v: Row): PricingPolicy => ({
    weekendDays: intList(String(v.weekend_days ?? '5,6'), [5, 6]),
    weekendPct: num(v.weekend_pct, 125),
    peakMonths: intList(String(v.peak_months ?? ''), []),
    peakPct: num(v.peak_pct, 130),
    lowMonths: intList(String(v.low_months ?? ''), []),
    lowPct: num(v.low_pct, 85),
  });
  const pubVenue = (v: Row) => ({
    id: v.id, name: v.name, slug: v.slug, city: v.city, address: v.address,
    phone: v.phone, email: v.email, currency: v.currency, description: v.description,
    weekendDays: intList(String(v.weekend_days ?? '5,6'), [5, 6]), weekendPct: v.weekend_pct,
    peakMonths: intList(String(v.peak_months ?? ''), []), peakPct: v.peak_pct,
    lowMonths: intList(String(v.low_months ?? ''), []), lowPct: v.low_pct,
    depositPct: v.deposit_pct,
  });

  const bookingLikes = (venueId: number, hallId?: number): BookingLike[] =>
    all(`SELECT id, hall_id, date, slot, status FROM bookings WHERE venue_id=? ${hallId ? 'AND hall_id=?' : ''}`,
      ...(hallId ? [venueId, hallId] : [venueId]))
      .map((b) => ({ id: num(b.id), hallId: num(b.hall_id), date: String(b.date), slot: b.slot as Slot, status: b.status as BookingStatus }));

  function decorateBooking(b: Row, today = todayISO()): Row {
    const inst = all('SELECT * FROM installments WHERE venue_id=? AND booking_id=? ORDER BY seq', b.venue_id, b.id)
      .map((i): Row => ({ ...i, status: installmentStatus(num(i.amount_minor), num(i.paid_minor), String(i.due_date), today) }));
    const paidMinor = inst.reduce((s, i) => s + num(i.paid_minor), 0);
    const overdueMinor = String(b.status) === 'cancelled' ? 0
      : inst.filter((i) => i.status === 'overdue')
        .reduce((s, i) => s + Math.max(0, num(i.amount_minor) - num(i.paid_minor)), 0);
    const hall = one('SELECT name, capacity FROM halls WHERE venue_id=? AND id=?', b.venue_id, b.hall_id);
    const client = one('SELECT name, phone, partner_name FROM clients WHERE venue_id=? AND id=?', b.venue_id, b.client_id);
    const pkg = b.package_id ? one('SELECT name FROM packages WHERE venue_id=? AND id=?', b.venue_id, b.package_id) : undefined;
    const taskAgg = one('SELECT COUNT(*) AS total, COALESCE(SUM(done),0) AS done FROM tasks WHERE venue_id=? AND booking_id=?', b.venue_id, b.id) ?? {};
    return {
      ...b, statusAr: BOOKING_STATUS_AR[b.status as BookingStatus] ?? b.status,
      slotAr: SLOT_AR[b.slot as Slot] ?? b.slot,
      hallName: hall?.name ?? '', hallCapacity: hall?.capacity ?? 0,
      effectiveCapacity: hall ? layoutCapacity(num(hall.capacity), b.layout as Layout) : 0,
      clientName: client?.name ?? '', clientPhone: client?.phone ?? '', partnerName: client?.partner_name ?? '',
      packageName: pkg?.name ?? '',
      installments: inst, paidMinor,
      balanceMinor: String(b.status) === 'cancelled' ? 0 : Math.max(0, num(b.total_minor) - paidMinor),
      overdueMinor, daysUntil: diffDays(today, String(b.date)),
      tables: tablesNeeded(num(b.guests)), staff: staffNeeded(num(b.guests)),
      tasksTotal: num(taskAgg.total), tasksDone: num(taskAgg.done),
    };
  }

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = token ? verifyToken(token) : null;
    if (!payload) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    req.auth = payload; next();
  };
  const vid = (req: Request): number => req.auth!.venueId;

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'afrah', version: '0.1.0' }));

  // ---------- Auth ----------
  app.post('/api/auth/register', (req, res) => {
    const venueName = str(req.body?.venueName); const slug = str(req.body?.slug).toLowerCase();
    const name = str(req.body?.name); const email = str(req.body?.email).toLowerCase();
    const password = str(req.body?.password);
    if (!venueName || !name || !email.includes('@')) return res.status(400).json({ error: 'أدخل اسم القاعة والاسم والبريد الإلكتروني' });
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'رابط القاعة: أحرف إنجليزية صغيرة وأرقام وشرطات' });
    if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور 8 أحرف على الأقل' });
    if (one('SELECT id FROM venues WHERE slug=?', slug)) return res.status(409).json({ error: 'رابط القاعة مستخدم من قبل' });
    if (one('SELECT id FROM users WHERE email=?', email)) return res.status(409).json({ error: 'البريد الإلكتروني مسجل من قبل' });
    const v = run('INSERT INTO venues (name, slug, city, currency) VALUES (?,?,?,?)',
      venueName, slug, str(req.body?.city), str(req.body?.currency, 'ILS') || 'ILS');
    const venueId = num(v.lastInsertRowid);
    const u = run('INSERT INTO users (venue_id, name, email, password_hash) VALUES (?,?,?,?)',
      venueId, name, email, hashPassword(password));
    const userId = num(u.lastInsertRowid);
    audit(venueId, userId, 'venue.register', 'venue', venueId, venueName);
    res.status(201).json({
      token: signToken({ sub: userId, venueId, email, role: 'owner' }),
      user: { id: userId, name, email, role: 'owner' }, venue: pubVenue(venueOf(venueId)),
    });
  });
  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body?.email).toLowerCase(); const password = str(req.body?.password);
    const user = one('SELECT * FROM users WHERE email=?', email);
    if (!user || !verifyPassword(password, String(user.password_hash)))
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
    res.json({
      token: signToken({ sub: num(user.id), venueId: num(user.venue_id), email, role: String(user.role) }),
      user: { id: user.id, name: user.name, email, role: user.role },
      venue: pubVenue(venueOf(num(user.venue_id))),
    });
  });
  app.post('/api/auth/logout', requireAuth, (_req, res) => res.json({ ok: true }));
  app.get('/api/me', requireAuth, (req, res) => {
    const user = one('SELECT id, name, email, role FROM users WHERE id=? AND venue_id=?', req.auth!.sub, vid(req));
    if (!user) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    res.json({ user, venue: pubVenue(venueOf(vid(req))) });
  });

  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/public/') || req.path === '/health' || req.path.startsWith('/auth/')) return next();
    return requireAuth(req, res, next);
  });

  // ---------- Venue settings ----------
  app.get('/api/venue', (req, res) => res.json({ venue: pubVenue(venueOf(vid(req))) }));
  app.patch('/api/venue', (req, res) => {
    const b = req.body ?? {}; const v = venueOf(vid(req));
    const slug = str(b.slug, String(v.slug)).toLowerCase();
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'رابط القاعة غير صالح' });
    if (one('SELECT id FROM venues WHERE slug=? AND id<>?', slug, vid(req)))
      return res.status(409).json({ error: 'رابط القاعة مستخدم من قبل' });
    const clampPct = (x: unknown, d: number) => Math.min(300, Math.max(10, int(x, d)));
    run(`UPDATE venues SET name=?, slug=?, city=?, address=?, phone=?, email=?, currency=?, description=?,
      weekend_days=?, weekend_pct=?, peak_months=?, peak_pct=?, low_months=?, low_pct=?, deposit_pct=? WHERE id=?`,
      str(b.name, String(v.name)), slug, str(b.city, String(v.city)), str(b.address, String(v.address)),
      str(b.phone, String(v.phone)), str(b.email, String(v.email)), str(b.currency, String(v.currency)),
      str(b.description, String(v.description)),
      intList(b.weekendDays, intList(String(v.weekend_days), [5, 6])).filter((d) => d <= 6).join(','),
      clampPct(b.weekendPct, num(v.weekend_pct)),
      intList(b.peakMonths, intList(String(v.peak_months), [])).filter((m) => m >= 1 && m <= 12).join(','),
      clampPct(b.peakPct, num(v.peak_pct)),
      intList(b.lowMonths, intList(String(v.low_months), [])).filter((m) => m >= 1 && m <= 12).join(','),
      clampPct(b.lowPct, num(v.low_pct)),
      Math.min(100, Math.max(0, int(b.depositPct, num(v.deposit_pct)))), vid(req));
    audit(vid(req), req.auth!.sub, 'venue.update', 'venue', vid(req));
    res.json({ venue: pubVenue(venueOf(vid(req))) });
  });

  // ---------- Generic catalog CRUD (halls / packages / addons / vendors) ----------
  function catalog(table: string, label: string, fields: [string, (b: Row, cur?: Row) => unknown][],
    searchOf: (b: Row, cur?: Row) => string, order = 'name') {
    app.get(`/api/${table}`, (req, res) => {
      const q = normalizeArabic(str(req.query.q));
      const rows = all(`SELECT * FROM ${table} WHERE venue_id=? ORDER BY ${order}`, vid(req));
      res.json({ [table]: q ? rows.filter((r) => String(r.search_key).includes(q)) : rows });
    });
    app.post(`/api/${table}`, (req, res) => {
      const b = (req.body ?? {}) as Row;
      if (!str(b.name)) return res.status(400).json({ error: `اسم ${label} مطلوب` });
      const cols = fields.map(([c]) => c);
      const r = run(`INSERT INTO ${table} (venue_id, ${cols.join(', ')}, search_key) VALUES (${['?', ...cols.map(() => '?'), '?'].join(',')})`,
        vid(req), ...fields.map(([, f]) => f(b)), searchOf(b));
      audit(vid(req), req.auth!.sub, `${table}.create`, table, num(r.lastInsertRowid), str(b.name));
      res.status(201).json({ item: one(`SELECT * FROM ${table} WHERE venue_id=? AND id=?`, vid(req), r.lastInsertRowid) });
    });
    app.patch(`/api/${table}/:id`, (req, res) => {
      const cur = one(`SELECT * FROM ${table} WHERE venue_id=? AND id=?`, vid(req), int(req.params.id));
      if (!cur) return res.status(404).json({ error: `${label} غير موجود` });
      const b = (req.body ?? {}) as Row;
      run(`UPDATE ${table} SET ${fields.map(([c]) => `${c}=?`).join(', ')}, search_key=? WHERE venue_id=? AND id=?`,
        ...fields.map(([, f]) => f(b, cur)), searchOf(b, cur), vid(req), cur.id);
      res.json({ item: one(`SELECT * FROM ${table} WHERE venue_id=? AND id=?`, vid(req), cur.id) });
    });
    app.delete(`/api/${table}/:id`, (req, res) => {
      const r = run(`UPDATE ${table} SET active=0 WHERE venue_id=? AND id=?`, vid(req), int(req.params.id));
      if (!num(r.changes)) return res.status(404).json({ error: `${label} غير موجود` });
      audit(vid(req), req.auth!.sub, `${table}.deactivate`, table, int(req.params.id));
      res.json({ ok: true });
    });
  }
  const nameF = (b: Row, cur?: Row) => str(b.name, cur ? String(cur.name) : '');
  const activeF = (b: Row, cur?: Row) => (b.active === undefined ? (cur ? cur.active : 1) : b.active ? 1 : 0);
  catalog('halls', 'القاعة', [
    ['name', nameF],
    ['capacity', (b, cur) => Math.max(1, int(b.capacity, cur ? num(cur.capacity) : 200))],
    ['min_guests', (b, cur) => Math.max(0, int(b.minGuests, cur ? num(cur.min_guests) : 0))],
    ['base_price_minor', (b, cur) => Math.max(0, int(b.basePriceMinor, cur ? num(cur.base_price_minor) : 0))],
    ['description', (b, cur) => str(b.description, cur ? String(cur.description) : '')],
    ['active', activeF],
  ], (b, cur) => searchKey(nameF(b, cur) as string, str(b.description, cur ? String(cur.description) : '')));
  catalog('packages', 'الباقة', [
    ['name', nameF],
    ['price_minor', (b, cur) => Math.max(0, int(b.priceMinor, cur ? num(cur.price_minor) : 0))],
    ['included_guests', (b, cur) => Math.max(0, int(b.includedGuests, cur ? num(cur.included_guests) : 0))],
    ['per_guest_minor', (b, cur) => Math.max(0, int(b.perGuestMinor, cur ? num(cur.per_guest_minor) : 0))],
    ['description', (b, cur) => str(b.description, cur ? String(cur.description) : '')],
    ['includes', (b, cur) => str(b.includes, cur ? String(cur.includes) : '')],
    ['active', activeF],
  ], (b, cur) => searchKey(nameF(b, cur) as string, str(b.description, cur ? String(cur.description) : '')));
  catalog('addons', 'الإضافة', [
    ['name', nameF],
    ['price_minor', (b, cur) => Math.max(0, int(b.priceMinor, cur ? num(cur.price_minor) : 0))],
    ['per_guest', (b, cur) => (b.perGuest === undefined ? (cur ? cur.per_guest : 0) : b.perGuest ? 1 : 0)],
    ['active', activeF],
  ], (b, cur) => searchKey(nameF(b, cur) as string));
  catalog('vendors', 'المورّد', [
    ['name', nameF],
    ['category', (b, cur) => str(b.category, cur ? String(cur.category) : '')],
    ['phone', (b, cur) => (b.phone ? normalizePhone(str(b.phone)) : cur ? String(cur.phone) : '')],
    ['email', (b, cur) => str(b.email, cur ? String(cur.email) : '')],
    ['price_minor', (b, cur) => Math.max(0, int(b.priceMinor, cur ? num(cur.price_minor) : 0))],
    ['notes', (b, cur) => str(b.notes, cur ? String(cur.notes) : '')],
    ['active', activeF],
  ], (b, cur) => searchKey(nameF(b, cur) as string, str(b.category, cur ? String(cur.category) : '')));

  // ---------- Clients ----------
  app.get('/api/clients', (req, res) => {
    const q = normalizeArabic(str(req.query.q));
    const rows = all('SELECT * FROM clients WHERE venue_id=? ORDER BY name', vid(req)).map((c): Row => ({
      ...c,
      bookingsCount: num(one('SELECT COUNT(*) AS c FROM bookings WHERE venue_id=? AND client_id=?', vid(req), c.id)?.c),
    }));
    res.json({ clients: q ? rows.filter((r) => String(r.search_key).includes(q)) : rows });
  });
  app.post('/api/clients', (req, res) => {
    const b = req.body ?? {}; const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'اسم العميل مطلوب' });
    if (!isValidPhone(str(b.phone))) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    const phone = normalizePhone(str(b.phone));
    if (one('SELECT id FROM clients WHERE venue_id=? AND phone=?', vid(req), phone))
      return res.status(409).json({ error: 'يوجد عميل بهذا الرقم أصلًا' });
    const r = run(`INSERT INTO clients (venue_id, name, phone, email, partner_name, notes, search_key)
      VALUES (?,?,?,?,?,?,?)`, vid(req), name, phone, str(b.email), str(b.partnerName), str(b.notes),
      searchKey(name, phone, str(b.partnerName)));
    audit(vid(req), req.auth!.sub, 'client.create', 'client', num(r.lastInsertRowid), name);
    res.status(201).json({ client: one('SELECT * FROM clients WHERE venue_id=? AND id=?', vid(req), r.lastInsertRowid) });
  });
  app.get('/api/clients/:id', (req, res) => {
    const c = one('SELECT * FROM clients WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!c) return res.status(404).json({ error: 'العميل غير موجود' });
    const bookings = all('SELECT * FROM bookings WHERE venue_id=? AND client_id=? ORDER BY date DESC', vid(req), c.id)
      .map((b) => decorateBooking(b));
    res.json({ client: c, bookings });
  });
  app.patch('/api/clients/:id', (req, res) => {
    const c = one('SELECT * FROM clients WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!c) return res.status(404).json({ error: 'العميل غير موجود' });
    const b = req.body ?? {};
    const phone = b.phone ? normalizePhone(str(b.phone)) : String(c.phone);
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    if (one('SELECT id FROM clients WHERE venue_id=? AND phone=? AND id<>?', vid(req), phone, c.id))
      return res.status(409).json({ error: 'يوجد عميل بهذا الرقم أصلًا' });
    const name = str(b.name, String(c.name));
    run(`UPDATE clients SET name=?, phone=?, email=?, partner_name=?, notes=?, search_key=? WHERE venue_id=? AND id=?`,
      name, phone, str(b.email, String(c.email)), str(b.partnerName, String(c.partner_name)),
      str(b.notes, String(c.notes)), searchKey(name, phone, str(b.partnerName, String(c.partner_name))), vid(req), c.id);
    res.json({ client: one('SELECT * FROM clients WHERE venue_id=? AND id=?', vid(req), c.id) });
  });
  app.delete('/api/clients/:id', (req, res) => {
    const used = one('SELECT id FROM bookings WHERE venue_id=? AND client_id=? LIMIT 1', vid(req), int(req.params.id));
    if (used) return res.status(409).json({ error: 'لا يمكن حذف عميل لديه حجوزات' });
    const r = run('DELETE FROM clients WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'العميل غير موجود' });
    audit(vid(req), req.auth!.sub, 'client.delete', 'client', int(req.params.id));
    res.json({ ok: true });
  });

  // ---------- Quote (live pricing preview) ----------
  type QuoteResult =
    | { ok: false; error: string; status: number }
    | { ok: true; hall: Row; pkg: Row | undefined; date: string; guests: number; layout: Layout;
        slot: Slot; addonRows: { addon: Row; qty: number }[];
        quote: ReturnType<typeof quoteBooking>; capacity: ReturnType<typeof capacityCheck>;
        conflict: ReturnType<typeof findConflict> };
  function buildQuote(venueId: number, b: Row): QuoteResult {
    const hall = one('SELECT * FROM halls WHERE venue_id=? AND id=?', venueId, int(b.hallId));
    if (!hall) return { ok: false, error: 'القاعة غير موجودة', status: 404 };
    const pkg = b.packageId ? one('SELECT * FROM packages WHERE venue_id=? AND id=?', venueId, int(b.packageId)) : undefined;
    if (b.packageId && !pkg) return { ok: false, error: 'الباقة غير موجودة', status: 404 };
    const date = isDate(b.date) ? String(b.date) : '';
    if (!date) return { ok: false, error: 'تاريخ المناسبة مطلوب', status: 400 };
    const guests = int(b.guests);
    const layout: Layout = isLayout(b.layout) ? b.layout : 'banquet';
    const slot: Slot = isSlot(b.slot) ? b.slot : 'evening';
    const addonRows: { addon: Row; qty: number }[] = [];
    for (const a of Array.isArray(b.addons) ? b.addons : []) {
      const addon = one('SELECT * FROM addons WHERE venue_id=? AND id=?', venueId, int((a as Row).addonId));
      if (!addon) return { ok: false, error: 'إحدى الإضافات غير موجودة', status: 404 };
      addonRows.push({ addon, qty: Math.max(1, int((a as Row).qty, 1)) });
    }
    const quote = quoteBooking({
      hallBaseMinor: num(hall.base_price_minor),
      packageMinor: pkg ? num(pkg.price_minor) : 0,
      includedGuests: pkg ? num(pkg.included_guests) : 0,
      perGuestMinor: pkg ? num(pkg.per_guest_minor) : 0,
      guests, date, policy: policyOf(venueOf(venueId)),
      discountPct: num(b.discountPct),
      addons: addonRows.map(({ addon, qty }) => ({
        name: String(addon.name), priceMinor: num(addon.price_minor), qty, perGuest: Boolean(num(addon.per_guest)),
      })),
    });
    const capacity = capacityCheck({ capacity: num(hall.capacity), minGuests: num(hall.min_guests) }, guests, layout);
    const conflict = findConflict(bookingLikes(venueId, num(hall.id)),
      { id: b.excludeBookingId ? int(b.excludeBookingId) : undefined, hallId: num(hall.id), date, slot, status: 'confirmed' });
    return { ok: true, hall, pkg, date, guests, layout, slot, addonRows, quote, capacity, conflict };
  }
  app.post('/api/quote', (req, res) => {
    const q = buildQuote(vid(req), (req.body ?? {}) as Row);
    if (!q.ok) return res.status(q.status).json({ error: q.error });
    res.json({
      quote: q.quote, capacity: q.capacity, available: !q.conflict,
      tables: tablesNeeded(q.guests), staff: staffNeeded(q.guests),
      freeSlots: freeSlots(bookingLikes(vid(req), num(q.hall.id)), num(q.hall.id), q.date),
    });
  });
  app.get('/api/availability', (req, res) => {
    const hallId = int(req.query.hallId); const date = isDate(req.query.date) ? String(req.query.date) : '';
    if (!hallId || !date) return res.status(400).json({ error: 'القاعة والتاريخ مطلوبان' });
    if (!one('SELECT id FROM halls WHERE venue_id=? AND id=?', vid(req), hallId))
      return res.status(404).json({ error: 'القاعة غير موجودة' });
    res.json({ date, hallId, freeSlots: freeSlots(bookingLikes(vid(req), hallId), hallId, date) });
  });

  // ---------- Bookings ----------
  app.get('/api/bookings', (req, res) => {
    const from = isDate(req.query.from) ? String(req.query.from) : '0000-01-01';
    const to = isDate(req.query.to) ? String(req.query.to) : '9999-12-31';
    const statusFilter = str(req.query.status);
    const q = normalizeArabic(str(req.query.q));
    let rows = all('SELECT * FROM bookings WHERE venue_id=? AND date>=? AND date<=? ORDER BY date, start_time',
      vid(req), from, to).map((b) => decorateBooking(b));
    if (statusFilter) rows = rows.filter((b) => b.status === statusFilter);
    if (q) rows = rows.filter((b) =>
      normalizeArabic(`${b.clientName} ${b.partnerName} ${b.code} ${b.hallName} ${b.event_type}`).includes(q));
    res.json({ bookings: rows });
  });
  app.post('/api/bookings', (req, res) => {
    const b = (req.body ?? {}) as Row;
    const client = one('SELECT * FROM clients WHERE venue_id=? AND id=?', vid(req), int(b.clientId));
    if (!client) return res.status(404).json({ error: 'العميل غير موجود' });
    const q = buildQuote(vid(req), b);
    if (!q.ok) return res.status(q.status).json({ error: q.error });
    if (!q.capacity.ok) return res.status(400).json({ error: q.capacity.message, reason: q.capacity.reason });
    if (q.conflict) return res.status(409).json({
      error: `القاعة محجوزة في هذا التاريخ (${SLOT_AR[q.slot]}) — اختر فترة أو تاريخًا آخر`, reason: 'double_booking',
    });
    const status: BookingStatus = b.status === 'confirmed' ? 'confirmed' : 'tentative';
    let code = bookingCode(Date.now() % 100000000 + Math.floor(Math.random() * 997));
    while (one('SELECT id FROM bookings WHERE venue_id=? AND code=?', vid(req), code))
      code = bookingCode(Math.floor(Math.random() * 100000000));
    const startTime = /^\d{2}:\d{2}$/.test(str(b.startTime)) ? str(b.startTime) : '19:00';
    const r = run(`INSERT INTO bookings (venue_id, code, hall_id, package_id, client_id, event_type, date, slot,
      start_time, guests, layout, status, hall_minor, package_minor, per_guest_minor, addons_minor,
      subtotal_minor, discount_minor, total_minor, weekend_pct, season, season_pct, notes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      vid(req), code, q.hall.id, q.pkg?.id ?? null, client.id, str(b.eventType, 'زفاف') || 'زفاف',
      q.date, q.slot, startTime, q.guests, q.layout, status,
      q.quote.hallMinor, q.quote.packageMinor, q.quote.perGuestTotalMinor, q.quote.addonsMinor,
      q.quote.subtotalMinor, q.quote.discountMinor, q.quote.totalMinor,
      q.quote.pricing.weekendPct, q.quote.pricing.season, q.quote.pricing.seasonPct, str(b.notes));
    const bookingId = num(r.lastInsertRowid);
    for (const { addon, qty } of q.addonRows) {
      const total = num(addon.price_minor) * qty * (num(addon.per_guest) ? q.guests : 1);
      run(`INSERT INTO booking_addons (venue_id, booking_id, addon_id, name, price_minor, qty, per_guest, total_minor)
        VALUES (?,?,?,?,?,?,?,?)`, vid(req), bookingId, addon.id, addon.name, addon.price_minor, qty, addon.per_guest, total);
    }
    const venue = venueOf(vid(req));
    const schedule = depositSchedule(q.quote.totalMinor, num(venue.deposit_pct, 30), todayISO(), q.date,
      Math.min(12, Math.max(1, int(b.installments, 2))));
    for (const line of schedule)
      run('INSERT INTO installments (venue_id, booking_id, seq, label, due_date, amount_minor) VALUES (?,?,?,?,?,?)',
        vid(req), bookingId, line.seq, line.label, line.dueDate, line.amountMinor);
    for (const t of generateTimeline(q.date, startTime))
      run('INSERT INTO tasks (venue_id, booking_id, title, category, due_date, due_time) VALUES (?,?,?,?,?,?)',
        vid(req), bookingId, t.title, t.category, t.dueDate, t.dueTime);
    audit(vid(req), req.auth!.sub, 'booking.create', 'booking', bookingId, code);
    notify(vid(req), 'booking_created', String(client.phone),
      `مرحبًا ${client.name}، تم تسجيل حجز ${str(b.eventType, 'زفاف')} في ${venue.name} يوم ${q.date} (${SLOT_AR[q.slot]}). كود الحجز ${code}، الإجمالي ${moneyAr(q.quote.totalMinor, String(venue.currency))}.`);
    res.status(201).json({ booking: decorateBooking(one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), bookingId)!) });
  });
  const bookingDetail = (venueId: number, id: number): Row | null => {
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', venueId, id);
    if (!b) return null;
    return {
      booking: decorateBooking(b),
      addons: all('SELECT * FROM booking_addons WHERE venue_id=? AND booking_id=? ORDER BY id', venueId, id),
      payments: all('SELECT * FROM payments WHERE venue_id=? AND booking_id=? ORDER BY paid_at DESC', venueId, id),
      vendors: all(`SELECT bv.*, v.name AS vendor_name, v.category, v.phone FROM booking_vendors bv
        JOIN vendors v ON v.id=bv.vendor_id AND v.venue_id=bv.venue_id
        WHERE bv.venue_id=? AND bv.booking_id=? ORDER BY bv.arrival_time`, venueId, id),
      tasks: all('SELECT * FROM tasks WHERE venue_id=? AND booking_id=? ORDER BY due_date, due_time', venueId, id),
    };
  };
  app.get('/api/bookings/:id', (req, res) => {
    const detail = bookingDetail(vid(req), int(req.params.id));
    if (!detail) return res.status(404).json({ error: 'الحجز غير موجود' });
    res.json(detail);
  });
  app.patch('/api/bookings/:id', (req, res) => {
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    const body = (req.body ?? {}) as Row;
    if (body.status && body.status !== b.status) {
      if (!canTransition(b.status as BookingStatus, body.status as BookingStatus))
        return res.status(400).json({ error: `لا يمكن نقل الحجز من «${BOOKING_STATUS_AR[b.status as BookingStatus]}» إلى هذه الحالة` });
      run('UPDATE bookings SET status=? WHERE venue_id=? AND id=?', body.status, vid(req), b.id);
      audit(vid(req), req.auth!.sub, 'booking.status', 'booking', num(b.id), String(body.status));
    }
    if (body.notes !== undefined || body.eventType !== undefined || body.startTime !== undefined)
      run('UPDATE bookings SET notes=?, event_type=?, start_time=? WHERE venue_id=? AND id=?',
        str(body.notes, String(b.notes)), str(body.eventType, String(b.event_type)),
        /^\d{2}:\d{2}$/.test(str(body.startTime)) ? str(body.startTime) : b.start_time, vid(req), b.id);
    // Reschedule / resize: re-check capacity + double-booking, then reprice.
    if (body.date !== undefined || body.slot !== undefined || body.hallId !== undefined ||
        body.guests !== undefined || body.layout !== undefined || body.packageId !== undefined) {
      if (String(b.status) === 'cancelled' || String(b.status) === 'completed')
        return res.status(400).json({ error: 'لا يمكن تعديل حجز ملغي أو منتهٍ' });
      const currentAddons = all('SELECT addon_id, qty FROM booking_addons WHERE venue_id=? AND booking_id=?', vid(req), b.id)
        .filter((a) => a.addon_id).map((a) => ({ addonId: a.addon_id, qty: a.qty }));
      const q = buildQuote(vid(req), {
        hallId: body.hallId ?? b.hall_id, packageId: body.packageId ?? b.package_id,
        date: body.date ?? b.date, slot: body.slot ?? b.slot, guests: body.guests ?? b.guests,
        layout: body.layout ?? b.layout, addons: currentAddons, excludeBookingId: b.id,
        discountPct: num(b.subtotal_minor) > 0 ? (num(b.discount_minor) / num(b.subtotal_minor)) * 100 : 0,
      });
      if (!q.ok) return res.status(q.status).json({ error: q.error });
      if (!q.capacity.ok) return res.status(400).json({ error: q.capacity.message, reason: q.capacity.reason });
      if (q.conflict) return res.status(409).json({ error: 'القاعة محجوزة في التاريخ/الفترة الجديدة', reason: 'double_booking' });
      const paid = num(one('SELECT COALESCE(SUM(paid_minor),0) AS s FROM installments WHERE venue_id=? AND booking_id=?', vid(req), b.id)?.s);
      if (q.quote.totalMinor < paid)
        return res.status(400).json({ error: 'الإجمالي الجديد أقل مما دُفع أصلًا — عالج الفرق يدويًا أولًا' });
      run(`UPDATE bookings SET hall_id=?, package_id=?, date=?, slot=?, guests=?, layout=?,
        hall_minor=?, package_minor=?, per_guest_minor=?, addons_minor=?, subtotal_minor=?,
        discount_minor=?, total_minor=?, weekend_pct=?, season=?, season_pct=? WHERE venue_id=? AND id=?`,
        q.hall.id, q.pkg?.id ?? null, q.date, q.slot, q.guests, q.layout,
        q.quote.hallMinor, q.quote.packageMinor, q.quote.perGuestTotalMinor, q.quote.addonsMinor,
        q.quote.subtotalMinor, q.quote.discountMinor, q.quote.totalMinor,
        q.quote.pricing.weekendPct, q.quote.pricing.season, q.quote.pricing.seasonPct, vid(req), b.id);
      // Rebuild the unpaid tail of the schedule around what is already paid.
      const remaining = q.quote.totalMinor - paid;
      run('DELETE FROM installments WHERE venue_id=? AND booking_id=? AND paid_minor=0', vid(req), b.id);
      const kept = all('SELECT * FROM installments WHERE venue_id=? AND booking_id=? ORDER BY seq', vid(req), b.id);
      const keptOwed = kept.reduce((s, i) => s + Math.max(0, num(i.amount_minor) - num(i.paid_minor)), 0);
      const extra = remaining - keptOwed;
      if (extra > 0)
        run('INSERT INTO installments (venue_id, booking_id, seq, label, due_date, amount_minor) VALUES (?,?,?,?,?,?)',
          vid(req), b.id, kept.length + 1, 'تسوية بعد التعديل', addDays(q.date, -7) < todayISO() ? todayISO() : addDays(q.date, -7), extra);
      audit(vid(req), req.auth!.sub, 'booking.reschedule', 'booking', num(b.id), `${q.date} ${q.slot}`);
    }
    res.json(bookingDetail(vid(req), num(b.id)));
  });
  app.get('/api/bookings/:id/refund-preview', (req, res) => {
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    const paid = num(one('SELECT COALESCE(SUM(paid_minor),0) AS s FROM installments WHERE venue_id=? AND booking_id=?', vid(req), b.id)?.s);
    res.json({ paidMinor: paid, refund: refundQuote(paid, String(b.date), todayISO()) });
  });
  app.post('/api/bookings/:id/cancel', (req, res) => {
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    if (!canTransition(b.status as BookingStatus, 'cancelled'))
      return res.status(400).json({ error: 'هذا الحجز لا يمكن إلغاؤه (ملغي أو منتهٍ أصلًا)' });
    const paid = num(one('SELECT COALESCE(SUM(paid_minor),0) AS s FROM installments WHERE venue_id=? AND booking_id=?', vid(req), b.id)?.s);
    const refund = refundQuote(paid, String(b.date), todayISO());
    run("UPDATE bookings SET status='cancelled', cancel_reason=?, refund_minor=? WHERE venue_id=? AND id=?",
      str(req.body?.reason), refund.refundMinor, vid(req), b.id);
    audit(vid(req), req.auth!.sub, 'booking.cancel', 'booking', num(b.id),
      `refund ${refund.refundMinor} (${refund.refundPct}%, ${refund.daysBefore}d before)`);
    const client = one('SELECT name, phone FROM clients WHERE venue_id=? AND id=?', vid(req), b.client_id);
    const venue = venueOf(vid(req));
    notify(vid(req), 'booking_cancelled', String(client?.phone ?? ''),
      `تم إلغاء حجز ${b.code} ليوم ${b.date}. المبلغ المسترد حسب سياسة الإلغاء: ${moneyAr(refund.refundMinor, String(venue.currency))} (${refund.refundPct}٪ مما دُفع).`);
    res.json({ ok: true, refund, paidMinor: paid, ...bookingDetail(vid(req), num(b.id)) });
  });
  app.post('/api/bookings/:id/payments', async (req, res) => {
    const venue = venueOf(vid(req));
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    if (String(b.status) === 'cancelled') return res.status(400).json({ error: 'الحجز ملغي — لا دفعات جديدة' });
    const amount = int(req.body?.amountMinor);
    if (amount <= 0) return res.status(400).json({ error: 'المبلغ يجب أن يكون أكبر من صفر' });
    const dec = decorateBooking(b);
    if (amount > num(dec.balanceMinor))
      return res.status(400).json({ error: `المبلغ أكبر من الرصيد المستحق (${moneyAr(num(dec.balanceMinor), String(venue.currency))})` });
    const receipt = `RC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    const r = run(`INSERT INTO payments (venue_id, booking_id, client_id, amount_minor, method, receipt_code, note)
      VALUES (?,?,?,?,?,?,?)`, vid(req), b.id, b.client_id, amount,
      str(req.body?.method, 'cash') || 'cash', receipt, str(req.body?.note));
    let remaining = amount;
    for (const inst of all('SELECT * FROM installments WHERE venue_id=? AND booking_id=? ORDER BY due_date, seq', vid(req), b.id)) {
      if (remaining <= 0) break;
      const owed = num(inst.amount_minor) - num(inst.paid_minor);
      if (owed <= 0) continue;
      const pay = Math.min(owed, remaining);
      run('UPDATE installments SET paid_minor=paid_minor+? WHERE venue_id=? AND id=?', pay, vid(req), inst.id);
      remaining -= pay;
    }
    audit(vid(req), req.auth!.sub, 'payment.create', 'payment', num(r.lastInsertRowid), receipt);
    const client = one('SELECT name, phone FROM clients WHERE venue_id=? AND id=?', vid(req), b.client_id);
    notify(vid(req), 'payment_received', String(client?.phone ?? ''),
      `تم استلام دفعة ${moneyAr(amount, String(venue.currency))} لحجز ${b.code} — إيصال ${receipt}. شكرًا ${client?.name ?? ''}.`);
    const qr = await QRCode.toDataURL(receipt, { width: 240, margin: 1 });
    res.status(201).json({
      payment: one('SELECT * FROM payments WHERE venue_id=? AND id=?', vid(req), r.lastInsertRowid),
      booking: decorateBooking(one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), b.id)!), qr,
    });
  });
  app.get('/api/bookings/:id/summary', async (req, res) => {
    const detail = bookingDetail(vid(req), int(req.params.id));
    if (!detail) return res.status(404).json({ error: 'الحجز غير موجود' });
    const venue = venueOf(vid(req));
    const b = detail.booking as Row;
    const qrText = `AFRAH|${venue.slug}|${b.code}|${b.date}|${b.slot}|${b.total_minor}`;
    const qr = await QRCode.toDataURL(qrText, { width: 320, margin: 1 });
    res.json({ ...detail, venue: pubVenue(venue), qr, qrText });
  });
  // Tasks checklist per booking
  app.post('/api/bookings/:id/tasks', (req, res) => {
    const b = one('SELECT id FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    const title = str(req.body?.title);
    if (!title) return res.status(400).json({ error: 'عنوان المهمة مطلوب' });
    const r = run('INSERT INTO tasks (venue_id, booking_id, title, category, due_date, due_time) VALUES (?,?,?,?,?,?)',
      vid(req), b.id, title, str(req.body?.category),
      isDate(req.body?.dueDate) ? req.body.dueDate : todayISO(),
      /^\d{2}:\d{2}$/.test(str(req.body?.dueTime)) ? str(req.body.dueTime) : '10:00');
    res.status(201).json({ task: one('SELECT * FROM tasks WHERE venue_id=? AND id=?', vid(req), r.lastInsertRowid) });
  });
  app.patch('/api/tasks/:id', (req, res) => {
    const t = one('SELECT * FROM tasks WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!t) return res.status(404).json({ error: 'المهمة غير موجودة' });
    run('UPDATE tasks SET done=?, title=?, due_date=?, due_time=? WHERE venue_id=? AND id=?',
      req.body?.done === undefined ? t.done : req.body.done ? 1 : 0,
      str(req.body?.title, String(t.title)),
      isDate(req.body?.dueDate) ? req.body.dueDate : t.due_date,
      /^\d{2}:\d{2}$/.test(str(req.body?.dueTime)) ? str(req.body.dueTime) : t.due_time, vid(req), t.id);
    res.json({ task: one('SELECT * FROM tasks WHERE venue_id=? AND id=?', vid(req), t.id) });
  });
  app.delete('/api/tasks/:id', (req, res) => {
    const r = run('DELETE FROM tasks WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'المهمة غير موجودة' });
    res.json({ ok: true });
  });
  // Vendors per booking
  app.post('/api/bookings/:id/vendors', (req, res) => {
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    const vendor = one('SELECT * FROM vendors WHERE venue_id=? AND id=?', vid(req), int(req.body?.vendorId));
    if (!vendor) return res.status(404).json({ error: 'المورّد غير موجود' });
    if (one('SELECT id FROM booking_vendors WHERE venue_id=? AND booking_id=? AND vendor_id=?', vid(req), b.id, vendor.id))
      return res.status(409).json({ error: 'المورّد مرتبط بهذا الحجز أصلًا' });
    const r = run(`INSERT INTO booking_vendors (venue_id, booking_id, vendor_id, role, arrival_time, cost_minor, status)
      VALUES (?,?,?,?,?,?,?)`, vid(req), b.id, vendor.id, str(req.body?.role, String(vendor.category)),
      /^\d{2}:\d{2}$/.test(str(req.body?.arrivalTime)) ? str(req.body.arrivalTime) : '',
      Math.max(0, int(req.body?.costMinor, num(vendor.price_minor))),
      ['pending', 'confirmed', 'done'].includes(str(req.body?.status)) ? str(req.body.status) : 'pending');
    audit(vid(req), req.auth!.sub, 'booking.vendor.add', 'booking', num(b.id), String(vendor.name));
    res.status(201).json({ item: one('SELECT * FROM booking_vendors WHERE venue_id=? AND id=?', vid(req), r.lastInsertRowid) });
  });
  app.patch('/api/booking-vendors/:id', (req, res) => {
    const bv = one('SELECT * FROM booking_vendors WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!bv) return res.status(404).json({ error: 'الربط غير موجود' });
    const status = str(req.body?.status, String(bv.status));
    if (!['pending', 'confirmed', 'done'].includes(status)) return res.status(400).json({ error: 'حالة غير صالحة' });
    run('UPDATE booking_vendors SET status=?, arrival_time=?, cost_minor=?, role=? WHERE venue_id=? AND id=?',
      status, /^\d{2}:\d{2}$/.test(str(req.body?.arrivalTime)) ? str(req.body.arrivalTime) : bv.arrival_time,
      Math.max(0, int(req.body?.costMinor, num(bv.cost_minor))), str(req.body?.role, String(bv.role)), vid(req), bv.id);
    res.json({ item: one('SELECT * FROM booking_vendors WHERE venue_id=? AND id=?', vid(req), bv.id) });
  });
  app.delete('/api/booking-vendors/:id', (req, res) => {
    const r = run('DELETE FROM booking_vendors WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'الربط غير موجود' });
    res.json({ ok: true });
  });
  app.get('/api/bookings/:id/run-sheet', (req, res) => {
    const b = one('SELECT * FROM bookings WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!b) return res.status(404).json({ error: 'الحجز غير موجود' });
    const assigned = all(`SELECT bv.arrival_time, v.name, v.category FROM booking_vendors bv
      JOIN vendors v ON v.id=bv.vendor_id AND v.venue_id=bv.venue_id
      WHERE bv.venue_id=? AND bv.booking_id=?`, vid(req), b.id);
    const toOffset = (arrival: string): number => {
      if (!/^\d{2}:\d{2}$/.test(arrival)) return -120;
      const [ah, am] = arrival.split(':').map(Number);
      const [sh, sm] = String(b.start_time).split(':').map(Number);
      return ah * 60 + am - (sh * 60 + sm);
    };
    res.json({
      timeline: generateTimeline(String(b.date), String(b.start_time)),
      vendors: vendorRunSheet(String(b.date), String(b.start_time),
        assigned.map((v) => ({ name: String(v.name), category: String(v.category), arrivalOffsetMin: toOffset(String(v.arrival_time)) }))),
    });
  });

  // ---------- Payments overview ----------
  app.get('/api/payments', (req, res) => {
    const rows = all(`SELECT p.*, c.name AS client_name, b.code AS booking_code, b.date AS event_date FROM payments p
      JOIN clients c ON c.id=p.client_id AND c.venue_id=p.venue_id
      JOIN bookings b ON b.id=p.booking_id AND b.venue_id=p.venue_id
      WHERE p.venue_id=? ORDER BY p.paid_at DESC LIMIT 200`, vid(req));
    const overdue = all(`SELECT i.*, c.name AS client_name, c.phone, b.code AS booking_code, b.date AS event_date
      FROM installments i
      JOIN bookings b ON b.id=i.booking_id AND b.venue_id=i.venue_id
      JOIN clients c ON c.id=b.client_id AND c.venue_id=i.venue_id
      WHERE i.venue_id=? AND i.paid_minor < i.amount_minor AND i.due_date < ? AND b.status<>'cancelled'
      ORDER BY i.due_date`, vid(req), todayISO());
    res.json({ payments: rows, overdue });
  });
  app.get('/api/payments/:id/receipt', async (req, res) => {
    const p = one(`SELECT p.*, c.name AS client_name, b.code AS booking_code FROM payments p
      JOIN clients c ON c.id=p.client_id AND c.venue_id=p.venue_id
      JOIN bookings b ON b.id=p.booking_id AND b.venue_id=p.venue_id
      WHERE p.venue_id=? AND p.id=?`, vid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'الإيصال غير موجود' });
    const qr = await QRCode.toDataURL(String(p.receipt_code), { width: 240, margin: 1 });
    res.json({ payment: p, venue: pubVenue(venueOf(vid(req))), qr });
  });

  // ---------- Inquiries (from the public page) ----------
  app.get('/api/inquiries', (req, res) => {
    const statusFilter = str(req.query.status);
    let rows = all(`SELECT i.*, h.name AS hall_name FROM inquiries i
      LEFT JOIN halls h ON h.id=i.hall_id AND h.venue_id=i.venue_id
      WHERE i.venue_id=? ORDER BY i.id DESC LIMIT 200`, vid(req));
    if (statusFilter) rows = rows.filter((r) => r.status === statusFilter);
    res.json({ inquiries: rows });
  });
  app.patch('/api/inquiries/:id', (req, res) => {
    const inq = one('SELECT * FROM inquiries WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!inq) return res.status(404).json({ error: 'الاستفسار غير موجود' });
    const status = str(req.body?.status, String(inq.status));
    if (!['new', 'contacted', 'converted', 'closed'].includes(status))
      return res.status(400).json({ error: 'حالة غير صالحة' });
    run('UPDATE inquiries SET status=? WHERE venue_id=? AND id=?', status, vid(req), inq.id);
    res.json({ inquiry: one('SELECT * FROM inquiries WHERE venue_id=? AND id=?', vid(req), inq.id) });
  });
  app.post('/api/inquiries/:id/convert', (req, res) => {
    const inq = one('SELECT * FROM inquiries WHERE venue_id=? AND id=?', vid(req), int(req.params.id));
    if (!inq) return res.status(404).json({ error: 'الاستفسار غير موجود' });
    let client = one('SELECT * FROM clients WHERE venue_id=? AND phone=?', vid(req), inq.phone);
    if (!client) {
      const r = run(`INSERT INTO clients (venue_id, name, phone, email, notes, search_key) VALUES (?,?,?,?,?,?)`,
        vid(req), inq.name, inq.phone, inq.email, `من استفسار الموقع: ${inq.message}`,
        searchKey(String(inq.name), String(inq.phone)));
      client = one('SELECT * FROM clients WHERE venue_id=? AND id=?', vid(req), r.lastInsertRowid);
    }
    run("UPDATE inquiries SET status='converted' WHERE venue_id=? AND id=?", vid(req), inq.id);
    audit(vid(req), req.auth!.sub, 'inquiry.convert', 'inquiry', num(inq.id), String(inq.name));
    res.json({ client, inquiry: one('SELECT * FROM inquiries WHERE venue_id=? AND id=?', vid(req), inq.id) });
  });

  // ---------- Dashboard / reports / logs ----------
  app.get('/api/dashboard', (req, res) => {
    const venue = venueOf(vid(req)); const today = todayISO();
    const bookings = all('SELECT * FROM bookings WHERE venue_id=? ORDER BY date', vid(req));
    const installments = all(`SELECT i.*, b.status AS booking_status FROM installments i
      JOIN bookings b ON b.id=i.booking_id AND b.venue_id=i.venue_id WHERE i.venue_id=?`, vid(req))
      .map((i) => ({
        amountMinor: num(i.amount_minor), paidMinor: num(i.paid_minor),
        dueDate: String(i.due_date), bookingStatus: i.booking_status as BookingStatus,
      }));
    const revenue = revenueSummary(
      bookings.map((b) => ({ status: b.status as BookingStatus, date: String(b.date), totalMinor: num(b.total_minor) })),
      installments, today);
    const upcoming = bookings
      .filter((b) => ['tentative', 'confirmed'].includes(String(b.status)) && String(b.date) >= today)
      .slice(0, 10).map((b) => decorateBooking(b, today));
    const collectedThisMonth = num(one(`SELECT COALESCE(SUM(amount_minor),0) AS s FROM payments
      WHERE venue_id=? AND substr(paid_at,1,7)=?`, vid(req), today.slice(0, 7))?.s);
    const tasksDue = all(`SELECT t.*, b.code AS booking_code, b.date AS event_date FROM tasks t
      JOIN bookings b ON b.id=t.booking_id AND b.venue_id=t.venue_id
      WHERE t.venue_id=? AND t.done=0 AND t.due_date<=? AND b.status<>'cancelled'
      ORDER BY t.due_date, t.due_time LIMIT 12`, vid(req), addDays(today, 7));
    const newInquiries = num(one("SELECT COUNT(*) AS c FROM inquiries WHERE venue_id=? AND status='new'", vid(req))?.c);
    const byMonth = all(`SELECT substr(date,1,7) AS month, COUNT(*) AS events, COALESCE(SUM(total_minor),0) AS total_minor
      FROM bookings WHERE venue_id=? AND status<>'cancelled' AND date>=? GROUP BY month ORDER BY month LIMIT 12`,
      vid(req), `${today.slice(0, 7)}-01`);
    res.json({
      venue: pubVenue(venue), revenue, upcoming, collectedThisMonth, tasksDue, newInquiries, byMonth,
      totalBookings: bookings.length,
      totalClients: num(one('SELECT COUNT(*) AS c FROM clients WHERE venue_id=?', vid(req))?.c),
      statusCounts: {
        tentative: bookings.filter((b) => b.status === 'tentative').length,
        confirmed: bookings.filter((b) => b.status === 'confirmed').length,
        completed: bookings.filter((b) => b.status === 'completed').length,
        cancelled: bookings.filter((b) => b.status === 'cancelled').length,
      },
    });
  });
  const sendCsv = (res: Response, filename: string, csv: string) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  };
  app.get('/api/reports/bookings.csv', (req, res) => {
    const rows = all('SELECT * FROM bookings WHERE venue_id=? ORDER BY date', vid(req)).map((b) => {
      const d = decorateBooking(b);
      return [b.code, b.date, d.slotAr, b.event_type, d.clientName, d.partnerName, d.hallName, d.packageName,
        b.guests, d.statusAr, num(b.total_minor) / 100, num(d.paidMinor) / 100, num(d.balanceMinor) / 100];
    });
    sendCsv(res, 'afrah-bookings.csv', buildCsv(
      ['الكود', 'التاريخ', 'الفترة', 'المناسبة', 'العميل', 'الشريك/ة', 'القاعة', 'الباقة', 'الضيوف', 'الحالة', 'الإجمالي', 'المدفوع', 'المتبقي'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/reports/payments.csv', (req, res) => {
    const rows = all(`SELECT p.*, c.name AS client_name, b.code AS booking_code FROM payments p
      JOIN clients c ON c.id=p.client_id AND c.venue_id=p.venue_id
      JOIN bookings b ON b.id=p.booking_id AND b.venue_id=p.venue_id
      WHERE p.venue_id=? ORDER BY p.paid_at`, vid(req))
      .map((p) => [p.paid_at, p.client_name, p.booking_code, num(p.amount_minor) / 100, p.method, p.receipt_code, p.note]);
    sendCsv(res, 'afrah-payments.csv', buildCsv(['التاريخ', 'العميل', 'الحجز', 'المبلغ', 'الطريقة', 'الإيصال', 'ملاحظة'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/reports/clients.csv', (req, res) => {
    const rows = all('SELECT * FROM clients WHERE venue_id=? ORDER BY name', vid(req)).map((c) => [
      c.name, c.partner_name, c.phone, c.email,
      num(one('SELECT COUNT(*) AS c FROM bookings WHERE venue_id=? AND client_id=?', vid(req), c.id)?.c), c.notes,
    ]);
    sendCsv(res, 'afrah-clients.csv', buildCsv(['الاسم', 'الشريك/ة', 'الهاتف', 'البريد', 'عدد الحجوزات', 'ملاحظات'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/reports/inquiries.csv', (req, res) => {
    const rows = all(`SELECT i.*, h.name AS hall_name FROM inquiries i
      LEFT JOIN halls h ON h.id=i.hall_id AND h.venue_id=i.venue_id
      WHERE i.venue_id=? ORDER BY i.created_at`, vid(req))
      .map((i) => [i.created_at, i.name, i.phone, i.date ?? '', i.slot, i.guests, i.hall_name ?? '', i.status, i.message]);
    sendCsv(res, 'afrah-inquiries.csv', buildCsv(['الوقت', 'الاسم', 'الهاتف', 'التاريخ المطلوب', 'الفترة', 'الضيوف', 'القاعة', 'الحالة', 'الرسالة'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/notifications', (req, res) =>
    res.json({ notifications: all('SELECT * FROM notifications WHERE venue_id=? ORDER BY id DESC LIMIT 100', vid(req)) }));
  app.get('/api/audit', (req, res) =>
    res.json({ audit: all('SELECT * FROM audit_log WHERE venue_id=? ORDER BY id DESC LIMIT 100', vid(req)) }));

  // ---------- Public venue page (no auth, rate-limited, no private data) ----------
  const publicHits = new Map<string, { count: number; reset: number }>();
  const rateLimited = (key: string, limit: number): boolean => {
    const now = Date.now(); const hit = publicHits.get(key);
    if (!hit || hit.reset < now) { publicHits.set(key, { count: 1, reset: now + 10 * 60000 }); return false; }
    hit.count++; return hit.count > limit;
  };
  const venueBySlug = (slug: string): Row | undefined =>
    one('SELECT * FROM venues WHERE slug=?', slug.toLowerCase());
  app.get('/api/public/:slug', async (req, res) => {
    const venue = venueBySlug(str(req.params.slug));
    if (!venue) return res.status(404).json({ error: 'القاعة غير موجودة' });
    const qr = await QRCode.toDataURL(`/venue/${venue.slug}`, { width: 240, margin: 1 });
    res.json({
      venue: {
        name: venue.name, slug: venue.slug, city: venue.city, address: venue.address,
        phone: venue.phone, email: venue.email, currency: venue.currency, description: venue.description,
      },
      halls: all('SELECT id, name, capacity, min_guests, base_price_minor, description FROM halls WHERE venue_id=? AND active=1 ORDER BY capacity', venue.id),
      packages: all('SELECT id, name, price_minor, included_guests, per_guest_minor, description, includes FROM packages WHERE venue_id=? AND active=1 ORDER BY price_minor', venue.id),
      addons: all('SELECT id, name, price_minor, per_guest FROM addons WHERE venue_id=? AND active=1 ORDER BY name', venue.id),
      qr,
    });
  });
  app.get('/api/public/:slug/availability', (req, res) => {
    const venue = venueBySlug(str(req.params.slug));
    if (!venue) return res.status(404).json({ error: 'القاعة غير موجودة' });
    const hallId = int(req.query.hallId); const date = isDate(req.query.date) ? String(req.query.date) : '';
    if (!hallId || !date) return res.status(400).json({ error: 'القاعة والتاريخ مطلوبان' });
    if (!one('SELECT id FROM halls WHERE venue_id=? AND id=? AND active=1', venue.id, hallId))
      return res.status(404).json({ error: 'القاعة غير موجودة' });
    // Booleans only — never who booked or for how much.
    res.json({ date, hallId, freeSlots: freeSlots(bookingLikes(num(venue.id), hallId), hallId, date) });
  });
  app.post('/api/public/:slug/inquiry', (req, res) => {
    const venue = venueBySlug(str(req.params.slug));
    if (!venue) return res.status(404).json({ error: 'القاعة غير موجودة' });
    if (rateLimited(`${req.ip}:${venue.slug}:inquiry`, 10))
      return res.status(429).json({ error: 'طلبات كثيرة — حاول بعد قليل' });
    const b = req.body ?? {}; const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'الاسم مطلوب' });
    if (!isValidPhone(str(b.phone))) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    const date = isDate(b.date) ? String(b.date) : null;
    if (b.date && !date) return res.status(400).json({ error: 'التاريخ غير صالح' });
    if (date && date < todayISO()) return res.status(400).json({ error: 'اختر تاريخًا قادمًا' });
    const slot: Slot = isSlot(b.slot) ? b.slot : 'evening';
    const hallId = b.hallId ? int(b.hallId) : null;
    if (hallId && !one('SELECT id FROM halls WHERE venue_id=? AND id=? AND active=1', venue.id, hallId))
      return res.status(404).json({ error: 'القاعة غير موجودة' });
    const r = run(`INSERT INTO inquiries (venue_id, name, phone, email, date, slot, guests, hall_id, message)
      VALUES (?,?,?,?,?,?,?,?,?)`, venue.id, name, normalizePhone(str(b.phone)), str(b.email),
      date, slot, Math.max(0, int(b.guests)), hallId, str(b.message).slice(0, 1000));
    audit(num(venue.id), null, 'inquiry.create', 'inquiry', num(r.lastInsertRowid), name);
    notify(num(venue.id), 'inquiry_received', normalizePhone(str(b.phone)),
      `شكرًا ${name}، وصل استفسارك إلى ${venue.name}${date ? ` عن يوم ${date}` : ''} وسنتواصل معك قريبًا.`);
    const available = hallId && date
      ? freeSlots(bookingLikes(num(venue.id), hallId), hallId, date).includes(slot) : null;
    res.status(201).json({ ok: true, available, message: 'وصلنا استفسارك — سنتواصل معك قريبًا' });
  });

  // ---------- Static client ----------
  const distClient = join(process.cwd(), 'dist-client');
  if (existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(join(distClient, 'index.html'));
    });
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'المسار غير موجود' }));
  return app;
}
