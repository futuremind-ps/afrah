import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRICING, addDays, addMonthsClamped, applyPct, bookingCode, buildCsv, canTransition,
  capacityCheck, datePricing, depositSchedule, diffDays, findConflict, freeSlots, generateTimeline,
  installmentStatus, isAvailable, isDate, isValidPhone, isValidSlug, layoutCapacity, moneyAr,
  normalizeArabic, normalizePhone, quoteBooking, refundQuote, revenueSummary, seasonFor,
  slotsOverlap, splitAmount, staffNeeded, tablesNeeded, vendorRunSheet, weekdayOf,
  type BookingLike,
} from '../src/domain.js';

test('date helpers: add/diff/month clamp/weekday', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(diffDays('2026-01-01', '2026-01-31'), 30);
  assert.equal(addMonthsClamped('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsClamped('2026-12-15', 2), '2027-02-15');
  assert.equal(weekdayOf('2026-01-02'), 5); // Friday
  assert.ok(isDate('2026-02-28'));
  assert.ok(!isDate('2026-02-30'));
  assert.ok(!isDate('28/02/2026'));
});

test('arabic normalization + phone + slug + code', () => {
  assert.equal(normalizeArabic('أحمد الخطيب'), 'احمد الخطيب');
  assert.equal(normalizeArabic('قاعة الياسمين'), 'قاعه الياسمين');
  assert.equal(normalizeArabic('٠٥٩٩'), '0599');
  assert.equal(normalizePhone('0599 111 001'), '970599111001');
  assert.equal(normalizePhone('+970599111001'), '970599111001');
  assert.ok(isValidPhone('0599111001'));
  assert.ok(!isValidPhone('123'));
  assert.ok(isValidSlug('yasmin-hall'));
  assert.ok(!isValidSlug('Yasmin Hall'));
  assert.match(bookingCode(42), /^AF-[A-Z0-9]{6}$/);
});

test('slots overlap: full_day blocks everything, others only themselves', () => {
  assert.ok(slotsOverlap('full_day', 'morning'));
  assert.ok(slotsOverlap('evening', 'full_day'));
  assert.ok(slotsOverlap('evening', 'evening'));
  assert.ok(!slotsOverlap('morning', 'evening'));
  assert.ok(!slotsOverlap('afternoon', 'evening'));
});

const existing: BookingLike[] = [
  { id: 1, hallId: 1, date: '2026-07-10', slot: 'evening', status: 'confirmed' },
  { id: 2, hallId: 1, date: '2026-07-11', slot: 'full_day', status: 'tentative' },
  { id: 3, hallId: 1, date: '2026-07-12', slot: 'evening', status: 'cancelled' },
  { id: 4, hallId: 2, date: '2026-07-10', slot: 'evening', status: 'confirmed' },
];
test('double-booking prevention across halls/dates/statuses', () => {
  assert.ok(findConflict(existing, { hallId: 1, date: '2026-07-10', slot: 'evening', status: 'confirmed' }));
  assert.ok(findConflict(existing, { hallId: 1, date: '2026-07-10', slot: 'full_day', status: 'confirmed' }));
  assert.ok(isAvailable(existing, { hallId: 1, date: '2026-07-10', slot: 'morning', status: 'confirmed' }));
  assert.ok(!isAvailable(existing, { hallId: 1, date: '2026-07-11', slot: 'morning', status: 'confirmed' })); // full_day hold
  assert.ok(isAvailable(existing, { hallId: 1, date: '2026-07-12', slot: 'evening', status: 'confirmed' })); // cancelled frees
  assert.ok(isAvailable(existing, { hallId: 3, date: '2026-07-10', slot: 'evening', status: 'confirmed' })); // other hall
  // editing a booking does not conflict with itself
  assert.ok(isAvailable(existing, { id: 1, hallId: 1, date: '2026-07-10', slot: 'evening', status: 'confirmed' }));
});
test('freeSlots reflects holds', () => {
  assert.deepEqual(freeSlots(existing, 1, '2026-07-10'), ['morning', 'afternoon']);
  assert.deepEqual(freeSlots(existing, 1, '2026-07-11'), []);
  assert.deepEqual(freeSlots(existing, 1, '2026-07-13'), ['morning', 'afternoon', 'evening', 'full_day']);
});
test('booking status transitions', () => {
  assert.ok(canTransition('tentative', 'confirmed'));
  assert.ok(canTransition('confirmed', 'completed'));
  assert.ok(canTransition('confirmed', 'cancelled'));
  assert.ok(!canTransition('completed', 'cancelled'));
  assert.ok(!canTransition('cancelled', 'confirmed'));
  assert.ok(!canTransition('tentative', 'completed'));
});

test('season detection, peak wins over low', () => {
  assert.equal(seasonFor('2026-07-10', DEFAULT_PRICING), 'peak');
  assert.equal(seasonFor('2026-01-15', DEFAULT_PRICING), 'low');
  assert.equal(seasonFor('2026-04-15', DEFAULT_PRICING), 'regular');
  const both = { ...DEFAULT_PRICING, lowMonths: [7] };
  assert.equal(seasonFor('2026-07-10', both), 'peak');
});
test('date pricing stacks weekend × season multiplicatively', () => {
  // 2026-07-10 is a Friday in peak season: 125% × 130% = 162.5%
  const p = datePricing('2026-07-10', DEFAULT_PRICING);
  assert.equal(p.isWeekend, true);
  assert.equal(p.season, 'peak');
  assert.equal(p.combinedPct, 162.5);
  // 2026-01-05 is a Monday in low season: 85%
  const low = datePricing('2026-01-05', DEFAULT_PRICING);
  assert.equal(low.isWeekend, false);
  assert.equal(low.combinedPct, 85);
  // regular weekday: 100%
  assert.equal(datePricing('2026-04-13', DEFAULT_PRICING).combinedPct, 100);
  assert.equal(applyPct(800000, 162.5), 1300000);
});

test('layout capacity factors', () => {
  assert.equal(layoutCapacity(600, 'banquet'), 600);
  assert.equal(layoutCapacity(600, 'theatre'), 750);
  assert.equal(layoutCapacity(600, 'mixed'), 510);
  assert.equal(layoutCapacity(600, 'standing'), 840);
});
test('capacity check: over, below minimum, invalid, ok', () => {
  const hall = { capacity: 250, minGuests: 80 };
  assert.equal(capacityCheck(hall, 200, 'banquet').ok, true);
  assert.equal(capacityCheck(hall, 200, 'banquet').utilizationPct, 80);
  const over = capacityCheck(hall, 300, 'banquet');
  assert.equal(over.ok, false); assert.equal(over.reason, 'over_capacity');
  assert.equal(capacityCheck(hall, 300, 'theatre').ok, true); // 312 theatre seats
  const below = capacityCheck(hall, 50, 'banquet');
  assert.equal(below.ok, false); assert.equal(below.reason, 'below_minimum');
  assert.equal(capacityCheck(hall, 0, 'banquet').reason, 'invalid_guests');
});
test('tables and staff rules of thumb', () => {
  assert.equal(tablesNeeded(450), 45);
  assert.equal(tablesNeeded(451), 46);
  assert.equal(tablesNeeded(0), 0);
  assert.equal(staffNeeded(450), 18);
  assert.equal(staffNeeded(10), 2);
});

test('quote: multipliers on hall+package only, per-guest and addons at face value', () => {
  const q = quoteBooking({
    hallBaseMinor: 800000, packageMinor: 1200000, includedGuests: 300, perGuestMinor: 4500,
    guests: 450, date: '2026-07-10', policy: DEFAULT_PRICING, // Fri + peak = 162.5%
    addons: [
      { name: 'ورد', priceMinor: 150000, qty: 1, perGuest: false },
      { name: 'حلويات', priceMinor: 900, qty: 1, perGuest: true },
    ],
  });
  assert.equal(q.hallMinor, 1300000);
  assert.equal(q.packageMinor, 1950000);
  assert.equal(q.extraGuests, 150);
  assert.equal(q.perGuestTotalMinor, 675000);
  assert.equal(q.addonsMinor, 150000 + 900 * 450);
  assert.equal(q.subtotalMinor, 1300000 + 1950000 + 675000 + 555000);
  assert.equal(q.totalMinor, q.subtotalMinor);
});
test('quote: discount, no package, guests under included', () => {
  const q = quoteBooking({
    hallBaseMinor: 250000, packageMinor: 0, includedGuests: 0, perGuestMinor: 0,
    guests: 90, date: '2026-04-13', policy: DEFAULT_PRICING, addons: [], discountPct: 10,
  });
  assert.equal(q.subtotalMinor, 250000);
  assert.equal(q.discountMinor, 25000);
  assert.equal(q.totalMinor, 225000);
  const under = quoteBooking({
    hallBaseMinor: 0, packageMinor: 700000, includedGuests: 200, perGuestMinor: 3200,
    guests: 150, date: '2026-04-13', policy: DEFAULT_PRICING, addons: [],
  });
  assert.equal(under.extraGuests, 0);
  assert.equal(under.perGuestTotalMinor, 0);
  assert.equal(under.totalMinor, 700000);
});

test('splitAmount remainder goes to first parts and sums exactly', () => {
  assert.deepEqual(splitAmount(100, 3), [34, 33, 33]);
  assert.deepEqual(splitAmount(1000, 1), [1000]);
  assert.equal(splitAmount(99991, 7).reduce((a, b) => a + b, 0), 99991);
});
test('deposit schedule: deposit first, rest monthly, sums to total', () => {
  const s = depositSchedule(1000000, 30, '2026-01-10', '2026-07-10', 2);
  assert.equal(s.length, 3);
  assert.equal(s[0].label, 'عربون');
  assert.equal(s[0].amountMinor, 300000);
  assert.equal(s[0].dueDate, '2026-01-10');
  assert.equal(s[1].dueDate, '2026-02-10');
  assert.equal(s[2].dueDate, '2026-03-10');
  assert.equal(s.reduce((sum, l) => sum + l.amountMinor, 0), 1000000);
});
test('deposit schedule: nothing due after event−7d; 100% deposit is one line', () => {
  const s = depositSchedule(500000, 30, '2026-07-01', '2026-07-20', 3);
  for (const line of s.slice(1)) assert.ok(line.dueDate <= '2026-07-13', line.dueDate);
  assert.equal(s.reduce((sum, l) => sum + l.amountMinor, 0), 500000);
  const full = depositSchedule(500000, 100, '2026-07-01', '2026-07-20', 3);
  assert.equal(full.length, 1);
  assert.equal(full[0].amountMinor, 500000);
});
test('installment status', () => {
  assert.equal(installmentStatus(100, 100, '2026-01-01', '2026-02-01'), 'paid');
  assert.equal(installmentStatus(100, 50, '2026-01-01', '2026-02-01'), 'overdue');
  assert.equal(installmentStatus(100, 50, '2026-03-01', '2026-02-01'), 'partial');
  assert.equal(installmentStatus(100, 0, '2026-03-01', '2026-02-01'), 'due');
});

test('cancellation refund tiers by days before', () => {
  const event = '2026-07-10';
  assert.equal(refundQuote(100000, event, '2026-04-01').refundPct, 100); // 100 days
  assert.equal(refundQuote(100000, event, '2026-05-01').refundPct, 75);  // 70 days
  assert.equal(refundQuote(100000, event, '2026-06-01').refundPct, 50);  // 39 days
  assert.equal(refundQuote(100000, event, '2026-06-25').refundPct, 25);  // 15 days
  assert.equal(refundQuote(100000, event, '2026-07-05').refundPct, 0);   // 5 days
  const q = refundQuote(100001, event, '2026-06-01');
  assert.equal(q.refundMinor + q.retainedMinor, 100001);
  assert.equal(refundQuote(100000, event, '2026-07-11').refundMinor, 0); // after event
  assert.equal(refundQuote(0, event, '2026-04-01').refundMinor, 0);
});

test('vendor timeline: sorted, anchored to event date and start time', () => {
  const t = generateTimeline('2026-07-10', '19:00');
  assert.ok(t.length >= 14);
  const keys = t.map((x) => `${x.dueDate} ${x.dueTime}`);
  assert.deepEqual(keys, [...keys].sort());
  assert.equal(t[0].dueDate, '2026-06-10'); // 30 days before
  const doors = t.find((x) => x.title.includes('فتح الأبواب'));
  assert.equal(doors?.dueDate, '2026-07-10');
  assert.equal(doors?.dueTime, '18:30');
  const setup = t.find((x) => x.title.includes('تجهيز القاعة'));
  assert.equal(setup?.dueTime, '13:00');
  const finalPay = t.find((x) => x.title.includes('الدفعة الأخيرة'));
  assert.equal(finalPay?.dueDate, '2026-07-03');
});
test('timeline wraps past midnight correctly', () => {
  const t = generateTimeline('2026-07-10', '20:00');
  const end = t[t.length - 1];
  assert.equal(end.dueDate, '2026-07-11'); // 20:00 + 4h = midnight next day
  assert.equal(end.dueTime, '00:00');
});
test('vendor run sheet sorts by arrival and computes times', () => {
  const sheet = vendorRunSheet('2026-07-10', '19:00', [
    { name: 'دي جي', category: 'صوت', arrivalOffsetMin: -90 },
    { name: 'زينة', category: 'زينة', arrivalOffsetMin: -240 },
    { name: 'تصوير', category: 'تصوير', arrivalOffsetMin: -180 },
  ]);
  assert.deepEqual(sheet.map((v) => v.name), ['زينة', 'تصوير', 'دي جي']);
  assert.equal(sheet[0].arrivalTime, '15:00');
  assert.equal(sheet[2].arrivalTime, '17:30');
});

test('revenue summary ignores cancelled bookings', () => {
  const r = revenueSummary(
    [
      { status: 'confirmed', date: '2026-02-10', totalMinor: 1000000 },
      { status: 'tentative', date: '2026-01-20', totalMinor: 500000 },
      { status: 'cancelled', date: '2026-01-15', totalMinor: 900000 },
      { status: 'completed', date: '2025-12-20', totalMinor: 700000 },
    ],
    [
      { amountMinor: 300000, paidMinor: 300000, dueDate: '2026-01-01', bookingStatus: 'confirmed' },
      { amountMinor: 700000, paidMinor: 0, dueDate: '2025-12-01', bookingStatus: 'confirmed' },
      { amountMinor: 900000, paidMinor: 100000, dueDate: '2025-12-01', bookingStatus: 'cancelled' },
    ],
    '2026-01-10',
  );
  assert.equal(r.pipelineMinor, 1500000);
  assert.equal(r.collectedMinor, 300000);
  assert.equal(r.outstandingMinor, 700000);
  assert.equal(r.overdueMinor, 700000);
  assert.equal(r.upcoming30, 1);
  assert.equal(r.thisMonthEvents, 1);
  assert.equal(r.confirmedCount, 1);
  assert.equal(r.tentativeCount, 1);
});

test('csv has UTF-8 BOM and escapes quotes; money formatting', () => {
  const csv = buildCsv(['الاسم', 'ملاحظة'], [['أحمد', 'قال "مرحبًا", ثم غادر']]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"قال ""مرحبًا"", ثم غادر"'));
  assert.equal(moneyAr(123456, 'ILS'), '1234.56 ₪');
  assert.equal(moneyAr(5000, 'JOD'), '50.00 د.أ');
});
