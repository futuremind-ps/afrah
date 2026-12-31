import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import {
  DEFAULT_PRICING, addDays, depositSchedule, generateTimeline, normalizePhone,
  quoteBooking, searchKey, todayISO, type Layout, type Slot,
} from './domain.js';

/**
 * Fictional demo data — every name, phone and amount below is invented for
 * demonstration. Idempotent: only seeds an empty database.
 */
export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM venues').get() as { c: number };
  if (existing.c > 0) return false;
  const today = todayISO();
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  const venueId = Number(run(`INSERT INTO venues (name, slug, city, address, phone, email, currency, description,
    weekend_days, weekend_pct, peak_months, peak_pct, low_months, low_pct, deposit_pct)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    'قاعة الياسمين للأفراح', 'yasmin-hall', 'رام الله', 'شارع الإرسال، بجانب الحديقة العامة (عنوان خيالي)',
    '970599000100', 'hello@yasmin-hall.example', 'ILS',
    'قاعة أفراح ومناسبات خيالية للعرض: ثلاث قاعات، باقات ضيافة كاملة، وحديقة خارجية للتصوير.',
    '5,6', 125, '6,7,8,9', 130, '1,2', 85, 30).lastInsertRowid);
  run('INSERT INTO users (venue_id, name, email, password_hash) VALUES (?,?,?,?)',
    venueId, 'مديرة القاعة', 'demo@afrah.app', hashPassword('demo1234'));

  // [key, name, capacity, minGuests, basePriceMinor, description]
  const hallDefs: [string, string, number, number, number, string][] = [
    ['grand', 'قاعة الياسمين الكبرى', 600, 200, 800000, 'القاعة الرئيسية بسقف عالٍ وثريات كريستال ومدخل مستقل للعروسين'],
    ['garden', 'قاعة الحديقة', 250, 80, 450000, 'إطلالة على الحديقة وواجهات زجاجية — مثالية لحفلات النهار والخطوبة'],
    ['pearl', 'قاعة اللؤلؤة', 120, 40, 250000, 'قاعة حميمية للمناسبات الصغيرة وأعياد الميلاد وحفلات الحنّة'],
  ];
  const halls: Record<string, number> = {};
  for (const [key, name, capacity, minGuests, price, desc] of hallDefs)
    halls[key] = Number(run(`INSERT INTO halls (venue_id, name, capacity, min_guests, base_price_minor, description, search_key)
      VALUES (?,?,?,?,?,?,?)`, venueId, name, capacity, minGuests, price, desc, searchKey(name, desc)).lastInsertRowid);

  // [key, name, priceMinor, includedGuests, perGuestMinor, description, includes]
  const packageDefs: [string, string, number, number, number, string, string][] = [
    ['royal', 'الباقة الملكية', 1200000, 300, 4500, 'ضيافة كاملة مع بوفيه عشاء فاخر', 'بوفيه عشاء، كعكة ٥ طبقات، عصائر طبيعية، قهوة عربية، طاولات وكراسٍ مذهّبة، إضاءة وصوت'],
    ['classic', 'الباقة الكلاسيكية', 700000, 200, 3200, 'الأكثر طلبًا: ضيافة متوازنة بسعر مدروس', 'بوفيه عشاء، كعكة، مشروبات غازية وعصير، قهوة، طاولات وكراسٍ، إضاءة أساسية'],
    ['light', 'باقة الضيافة الخفيفة', 300000, 100, 1800, 'للخطوبة والمناسبات القصيرة', 'حلويات شرقية وغربية، عصير وقهوة، طاولات وكراسٍ'],
  ];
  const packages: Record<string, number> = {};
  for (const [key, name, price, included, perGuest, desc, includes] of packageDefs)
    packages[key] = Number(run(`INSERT INTO packages (venue_id, name, price_minor, included_guests, per_guest_minor, description, includes, search_key)
      VALUES (?,?,?,?,?,?,?,?)`, venueId, name, price, included, perGuest, desc, includes, searchKey(name, desc)).lastInsertRowid);

  // [key, name, priceMinor, perGuest]
  const addonDefs: [string, string, number, number][] = [
    ['flowers', 'تنسيق ورد طبيعي للطاولات', 150000, 0],
    ['led', 'شاشة LED كبيرة', 120000, 0],
    ['zffa', 'فرقة زفّة', 200000, 0],
    ['valet', 'خدمة صفّ سيارات', 80000, 0],
    ['sweets', 'ركن حلويات إضافي (للضيف)', 900, 1],
    ['juice', 'عصير طبيعي فاخر (للضيف)', 700, 1],
  ];
  const addons: Record<string, number> = {};
  for (const [key, name, price, perGuest] of addonDefs)
    addons[key] = Number(run(`INSERT INTO addons (venue_id, name, price_minor, per_guest, search_key)
      VALUES (?,?,?,?,?)`, venueId, name, price, perGuest, searchKey(name)).lastInsertRowid);
  const addonByKey = Object.fromEntries(addonDefs.map(([k, name, price, perGuest]) => [k, { name, price, perGuest }]));

  // [key, name, category, phone, priceMinor]
  const vendorDefs: [string, string, string, string, number][] = [
    ['photo', 'استوديو نور للتصوير', 'تصوير', '0599000201', 250000],
    ['dj', 'دي جي سامر', 'صوت ودي جي', '0599000202', 150000],
    ['decor', 'لمسة للزينة والورد', 'زينة', '0599000203', 180000],
    ['sweets', 'حلويات الشرق', 'ضيافة', '0599000204', 90000],
    ['makeup', 'صالون رنا للتجميل', 'تجميل', '0599000205', 60000],
  ];
  const vendors: Record<string, number> = {};
  for (const [key, name, category, phone, price] of vendorDefs)
    vendors[key] = Number(run(`INSERT INTO vendors (venue_id, name, category, phone, price_minor, search_key)
      VALUES (?,?,?,?,?,?)`, venueId, name, category, normalizePhone(phone), price, searchKey(name, category)).lastInsertRowid);

  // [name, partner, phone]
  const clientDefs: [string, string, string][] = [
    ['أحمد الخطيب', 'سارة النجار', '0599111001'],
    ['يوسف عودة', 'مريم زيدان', '0599111002'],
    ['خالد منصور', 'هبة القاضي', '0599111003'],
    ['ريم الشامي', '', '0599111004'],
    ['طارق أبو عيشة', 'نور الدين حسن', '0599111005'],
    ['ليان حداد', 'كريم ناصر', '0599111006'],
  ];
  const clients: number[] = clientDefs.map(([name, partner, phone]) =>
    Number(run(`INSERT INTO clients (venue_id, name, phone, partner_name, search_key) VALUES (?,?,?,?,?)`,
      venueId, name, normalizePhone(phone), partner, searchKey(name, phone, partner)).lastInsertRowid));

  interface BookingDef {
    client: number; hall: string; pkg: string; offset: number; slot: Slot; guests: number;
    layout: Layout; status: string; eventType: string; addons: string[]; paidInstallments: number;
    installments: number; vendors: [string, string][];
  }
  const bookingDefs: BookingDef[] = [
    { client: 0, hall: 'grand', pkg: 'royal', offset: 21, slot: 'evening', guests: 450, layout: 'banquet',
      status: 'confirmed', eventType: 'زفاف', addons: ['flowers', 'led', 'zffa'], paidInstallments: 1, installments: 3,
      vendors: [['photo', '16:00'], ['dj', '17:30'], ['decor', '15:00']] },
    { client: 1, hall: 'garden', pkg: 'classic', offset: 9, slot: 'evening', guests: 220, layout: 'mixed',
      status: 'confirmed', eventType: 'خطوبة', addons: ['sweets'], paidInstallments: 2, installments: 2,
      vendors: [['photo', '17:00'], ['sweets', '17:30']] },
    { client: 2, hall: 'grand', pkg: 'classic', offset: 45, slot: 'evening', guests: 500, layout: 'banquet',
      status: 'tentative', eventType: 'زفاف', addons: ['valet'], paidInstallments: 0, installments: 3,
      vendors: [] },
    { client: 3, hall: 'pearl', pkg: 'light', offset: 5, slot: 'afternoon', guests: 90, layout: 'theatre',
      status: 'confirmed', eventType: 'حنّة', addons: ['juice'], paidInstallments: 1, installments: 1,
      vendors: [['makeup', '13:00']] },
    { client: 4, hall: 'garden', pkg: 'classic', offset: -12, slot: 'evening', guests: 200, layout: 'banquet',
      status: 'completed', eventType: 'زفاف', addons: [], paidInstallments: 3, installments: 2,
      vendors: [['dj', '17:30']] },
    { client: 5, hall: 'grand', pkg: 'royal', offset: 70, slot: 'full_day', guests: 580, layout: 'banquet',
      status: 'confirmed', eventType: 'زفاف', addons: ['flowers', 'zffa', 'valet', 'sweets'], paidInstallments: 1, installments: 4,
      vendors: [['photo', '14:00'], ['decor', '12:00']] },
    { client: 1, hall: 'pearl', pkg: 'light', offset: 33, slot: 'morning', guests: 60, layout: 'standing',
      status: 'tentative', eventType: 'عيد ميلاد', addons: [], paidInstallments: 0, installments: 2,
      vendors: [] },
  ];
  const hallByKey = Object.fromEntries(hallDefs.map(([k, name, cap, min, price]) => [k, { name, cap, min, price }]));
  const pkgByKey = Object.fromEntries(packageDefs.map(([k, name, price, included, perGuest]) => [k, { name, price, included, perGuest }]));

  bookingDefs.forEach((def, idx) => {
    const date = addDays(today, def.offset);
    const hall = hallByKey[def.hall]; const pkg = pkgByKey[def.pkg];
    const quote = quoteBooking({
      hallBaseMinor: hall.price, packageMinor: pkg.price, includedGuests: pkg.included,
      perGuestMinor: pkg.perGuest, guests: def.guests, date, policy: DEFAULT_PRICING,
      addons: def.addons.map((k) => ({ name: addonByKey[k].name, priceMinor: addonByKey[k].price, qty: 1, perGuest: Boolean(addonByKey[k].perGuest) })),
    });
    const code = `AF-DEMO${String(idx + 1).padStart(2, '0')}`;
    const bookingId = Number(run(`INSERT INTO bookings (venue_id, code, hall_id, package_id, client_id, event_type,
      date, slot, start_time, guests, layout, status, hall_minor, package_minor, per_guest_minor, addons_minor,
      subtotal_minor, discount_minor, total_minor, weekend_pct, season, season_pct)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      venueId, code, halls[def.hall], packages[def.pkg], clients[def.client], def.eventType, date, def.slot,
      def.slot === 'morning' ? '11:00' : def.slot === 'afternoon' ? '16:00' : '19:00',
      def.guests, def.layout, def.status, quote.hallMinor, quote.packageMinor, quote.perGuestTotalMinor,
      quote.addonsMinor, quote.subtotalMinor, quote.discountMinor, quote.totalMinor,
      quote.pricing.weekendPct, quote.pricing.season, quote.pricing.seasonPct).lastInsertRowid);
    for (const k of def.addons) {
      const a = addonByKey[k];
      run(`INSERT INTO booking_addons (venue_id, booking_id, addon_id, name, price_minor, qty, per_guest, total_minor)
        VALUES (?,?,?,?,?,?,?,?)`, venueId, bookingId, addons[k], a.name, a.price, 1, a.perGuest,
        a.price * (a.perGuest ? def.guests : 1));
    }
    const bookedOn = addDays(today, Math.min(-1, def.offset - 60));
    const schedule = depositSchedule(quote.totalMinor, 30, bookedOn, date, def.installments);
    schedule.forEach((line, i) => {
      const paid = i < def.paidInstallments ? line.amountMinor : 0;
      run(`INSERT INTO installments (venue_id, booking_id, seq, label, due_date, amount_minor, paid_minor)
        VALUES (?,?,?,?,?,?,?)`, venueId, bookingId, line.seq, line.label, line.dueDate, line.amountMinor, paid);
      if (paid > 0)
        run(`INSERT INTO payments (venue_id, booking_id, client_id, amount_minor, method, receipt_code, paid_at)
          VALUES (?,?,?,?,?,?,?)`, venueId, bookingId, clients[def.client], paid,
          i % 2 ? 'transfer' : 'cash', `RC-DEMO${idx + 1}${i + 1}`, `${line.dueDate} 12:00:00`);
    });
    for (const t of generateTimeline(date, '19:00')) {
      const done = def.status === 'completed' || t.dueDate < today ? 1 : 0;
      run('INSERT INTO tasks (venue_id, booking_id, title, category, due_date, due_time, done) VALUES (?,?,?,?,?,?,?)',
        venueId, bookingId, t.title, t.category, t.dueDate, t.dueTime, done);
    }
    for (const [vendorKey, arrival] of def.vendors) {
      const v = vendorDefs.find(([k]) => k === vendorKey)!;
      run(`INSERT INTO booking_vendors (venue_id, booking_id, vendor_id, role, arrival_time, cost_minor, status)
        VALUES (?,?,?,?,?,?,?)`, venueId, bookingId, vendors[vendorKey], v[2], arrival, v[4],
        def.status === 'completed' ? 'done' : 'confirmed');
    }
  });

  const inquiryDefs: [string, string, number, Slot, number, string, string, string][] = [
    ['دانا سالم', '0599222001', 40, 'evening', 350, 'grand', 'new', 'هل القاعة الكبرى متاحة لزفاف في هذا التاريخ؟ وما سعر الباقة الملكية؟'],
    ['عمر فاروق', '0599222002', 18, 'afternoon', 100, 'pearl', 'contacted', 'نبحث عن قاعة لخطوبة صغيرة بعد الظهر.'],
    ['سلمى عزيز', '0599222003', 90, 'evening', 500, 'grand', 'new', 'زفاف كبير — هل تتوفر خدمة صف سيارات؟'],
  ];
  for (const [name, phone, offset, slot, guests, hallKey, status, message] of inquiryDefs)
    run(`INSERT INTO inquiries (venue_id, name, phone, date, slot, guests, hall_id, message, status)
      VALUES (?,?,?,?,?,?,?,?,?)`, venueId, name, normalizePhone(phone), addDays(today, offset),
      slot, guests, halls[hallKey], message, status);

  run(`INSERT INTO notifications (venue_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)`,
    venueId, 'log', normalizePhone('0599111001'), 'booking_created',
    'مرحبًا أحمد الخطيب، تم تسجيل حجز زفاف في قاعة الياسمين للأفراح. كود الحجز AF-DEMO01. (رسالة تجريبية مسجّلة فقط — لم تُرسل)', 'logged');
  run(`INSERT INTO audit_log (venue_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)`,
    venueId, null, 'venue.seed', 'venue', venueId, 'Fictional demo seed');
  return true;
}
