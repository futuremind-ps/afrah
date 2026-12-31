// Afrah domain engine — pure, dependency-free. All money is integer minor units.
// Dates are ISO calendar dates (YYYY-MM-DD) handled in UTC to avoid TZ drift.

export const todayISO = (d = new Date()): string => d.toISOString().slice(0, 10);
const parse = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s)) &&
  new Date(parse(s)).toISOString().slice(0, 10) === s;
export function addDays(iso: string, days: number): string {
  return new Date(parse(iso) + days * 86400000).toISOString().slice(0, 10);
}
export const diffDays = (from: string, to: string): number =>
  Math.round((parse(to) - parse(from)) / 86400000);
/** Add months, clamping to month end (Jan 31 + 1mo = Feb 28/29). */
export function addMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
/** 0 = Sunday … 6 = Saturday (UTC, matching the stored calendar date). */
export const weekdayOf = (iso: string): number => new Date(parse(iso)).getUTCDay();
export const monthOf = (iso: string): number => Number(iso.slice(5, 7));

// ---------- Arabic text & phone ----------
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[ً-ٰٟ]/g, '') // diacritics
    .replace(/ـ/g, '') // tatweel
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
export const searchKey = (...parts: (string | null | undefined)[]): string =>
  normalizeArabic(parts.filter(Boolean).join(' '));
export function normalizePhone(input: string): string {
  let p = normalizeArabic(input || '').replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  if (/^0\d{8,9}$/.test(p)) p = `970${p.slice(1)}`; // local PS mobile -> intl
  return p;
}
export const isValidPhone = (input: string): boolean => /^\d{9,15}$/.test(normalizePhone(input));
export const isValidSlug = (s: string): boolean => /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
export function bookingCode(seed: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = Math.abs(seed) + 104729; let out = '';
  for (let i = 0; i < 6; i++) { out += chars[n % chars.length]; n = Math.floor(n / chars.length) + 37 * (i + 1); }
  return `AF-${out}`;
}

// ---------- Slots & double-booking prevention ----------
export type Slot = 'morning' | 'afternoon' | 'evening' | 'full_day';
export const SLOTS: Slot[] = ['morning', 'afternoon', 'evening', 'full_day'];
export const SLOT_AR: Record<Slot, string> = {
  morning: 'صباحي', afternoon: 'بعد الظهر', evening: 'مسائي', full_day: 'يوم كامل',
};
export const isSlot = (s: unknown): s is Slot => typeof s === 'string' && (SLOTS as string[]).includes(s);
/** A full-day booking blocks every slot; otherwise only the same slot clashes. */
export function slotsOverlap(a: Slot, b: Slot): boolean {
  return a === 'full_day' || b === 'full_day' || a === b;
}
export type BookingStatus = 'tentative' | 'confirmed' | 'completed' | 'cancelled';
export const BOOKING_STATUS_AR: Record<BookingStatus, string> = {
  tentative: 'حجز مبدئي', confirmed: 'مؤكد', completed: 'تمّت المناسبة', cancelled: 'ملغي',
};
/** Statuses that still hold the hall. Cancelled bookings free the slot. */
export const BLOCKING_STATUSES: BookingStatus[] = ['tentative', 'confirmed', 'completed'];
export interface BookingLike { id?: number; hallId: number; date: string; slot: Slot; status: BookingStatus }
export function findConflict(existing: BookingLike[], candidate: BookingLike): BookingLike | null {
  return existing.find((b) =>
    b.hallId === candidate.hallId && b.date === candidate.date &&
    BLOCKING_STATUSES.includes(b.status) && slotsOverlap(b.slot, candidate.slot) &&
    (candidate.id === undefined || b.id !== candidate.id)) ?? null;
}
export const isAvailable = (existing: BookingLike[], candidate: BookingLike): boolean =>
  findConflict(existing, candidate) === null;
/** Which slots of a hall/date are still free (for the public availability check). */
export function freeSlots(existing: BookingLike[], hallId: number, date: string): Slot[] {
  return SLOTS.filter((slot) => isAvailable(existing, { hallId, date, slot, status: 'confirmed' }));
}
const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  tentative: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled', 'tentative'],
  completed: [],
  cancelled: [],
};
export const canTransition = (from: BookingStatus, to: BookingStatus): boolean =>
  TRANSITIONS[from]?.includes(to) ?? false;

// ---------- Date pricing: weekend & season multipliers ----------
export interface PricingPolicy {
  weekendDays: number[];      // e.g. [5, 6] = Friday + Saturday
  weekendPct: number;         // 125 = +25% on weekend dates
  peakMonths: number[];       // e.g. [6,7,8,9] wedding season
  peakPct: number;            // 130 = +30% in peak season
  lowMonths: number[];        // e.g. [1,2]
  lowPct: number;             // 85 = −15% in low season
}
export const DEFAULT_PRICING: PricingPolicy = {
  weekendDays: [5, 6], weekendPct: 125, peakMonths: [6, 7, 8, 9], peakPct: 130,
  lowMonths: [1, 2], lowPct: 85,
};
export type Season = 'peak' | 'low' | 'regular';
export const SEASON_AR: Record<Season, string> = { peak: 'موسم ذروة', low: 'موسم هادئ', regular: 'موسم عادي' };
export function seasonFor(date: string, policy: PricingPolicy): Season {
  const m = monthOf(date);
  if (policy.peakMonths.includes(m)) return 'peak'; // peak wins if a month is in both lists
  if (policy.lowMonths.includes(m)) return 'low';
  return 'regular';
}
export interface DatePricing {
  date: string; isWeekend: boolean; season: Season;
  weekendPct: number; seasonPct: number; combinedPct: number;
}
/** Multipliers stack multiplicatively: weekend 125% × peak 130% = 162.5%. */
export function datePricing(date: string, policy: PricingPolicy): DatePricing {
  const isWeekend = policy.weekendDays.includes(weekdayOf(date));
  const season = seasonFor(date, policy);
  const weekendPct = isWeekend ? policy.weekendPct : 100;
  const seasonPct = season === 'peak' ? policy.peakPct : season === 'low' ? policy.lowPct : 100;
  return { date, isWeekend, season, weekendPct, seasonPct, combinedPct: (weekendPct * seasonPct) / 100 };
}
export const applyPct = (minor: number, pct: number): number => Math.round((minor * pct) / 100);

// ---------- Capacity & layout ----------
export type Layout = 'banquet' | 'theatre' | 'mixed' | 'standing';
export const LAYOUTS: Layout[] = ['banquet', 'theatre', 'mixed', 'standing'];
export const LAYOUT_AR: Record<Layout, string> = {
  banquet: 'طاولات عشاء', theatre: 'كراسٍ (مسرحي)', mixed: 'مختلط', standing: 'وقوف',
};
/**
 * Hall capacity is stored as the banquet (round-table) maximum. Other layouts
 * fit a different share of that number: theatre rows and standing fit more
 * people, a mixed layout with a dance floor fits fewer.
 */
export const LAYOUT_FACTOR: Record<Layout, number> = { banquet: 1, theatre: 1.25, mixed: 0.85, standing: 1.4 };
export const isLayout = (s: unknown): s is Layout => typeof s === 'string' && (LAYOUTS as string[]).includes(s);
export const layoutCapacity = (hallCapacity: number, layout: Layout): number =>
  Math.floor(hallCapacity * LAYOUT_FACTOR[layout]);
export interface CapacityCheck {
  ok: boolean; effectiveCapacity: number; utilizationPct: number;
  reason?: 'over_capacity' | 'below_minimum' | 'invalid_guests'; message?: string;
}
export function capacityCheck(
  hall: { capacity: number; minGuests: number }, guests: number, layout: Layout,
): CapacityCheck {
  const effectiveCapacity = layoutCapacity(hall.capacity, layout);
  const utilizationPct = effectiveCapacity > 0 ? Math.round((guests / effectiveCapacity) * 100) : 0;
  if (!Number.isInteger(guests) || guests <= 0)
    return { ok: false, effectiveCapacity, utilizationPct, reason: 'invalid_guests', message: 'عدد الضيوف غير صالح' };
  if (guests > effectiveCapacity)
    return { ok: false, effectiveCapacity, utilizationPct, reason: 'over_capacity',
      message: `عدد الضيوف (${guests}) يتجاوز سعة القاعة بتوزيع «${LAYOUT_AR[layout]}» (${effectiveCapacity})` };
  if (guests < hall.minGuests)
    return { ok: false, effectiveCapacity, utilizationPct, reason: 'below_minimum',
      message: `الحد الأدنى لضيوف هذه القاعة ${hall.minGuests}` };
  return { ok: true, effectiveCapacity, utilizationPct };
}
export const tablesNeeded = (guests: number, perTable = 10): number =>
  guests <= 0 ? 0 : Math.ceil(guests / Math.max(1, perTable));
/** Rough staffing rule of thumb: one server per 25 guests, minimum 2. */
export const staffNeeded = (guests: number): number => (guests <= 0 ? 0 : Math.max(2, Math.ceil(guests / 25)));

// ---------- Package costing with add-ons ----------
export interface AddonLine { name: string; priceMinor: number; qty: number; perGuest: boolean }
export const addonTotal = (a: AddonLine, guests: number): number =>
  Math.max(0, a.priceMinor) * Math.max(0, a.qty) * (a.perGuest ? Math.max(0, guests) : 1);
export interface QuoteInput {
  hallBaseMinor: number;
  packageMinor: number;        // flat package price (0 = hall only)
  includedGuests: number;      // guests already covered by the package
  perGuestMinor: number;       // charge per guest beyond includedGuests
  guests: number;
  addons: AddonLine[];
  date: string;
  policy: PricingPolicy;
  discountPct?: number;        // 0–90, applied to the subtotal
}
export interface Quote {
  pricing: DatePricing;
  hallMinor: number;           // hall base after date multipliers
  packageMinor: number;        // package base after date multipliers
  extraGuests: number;
  perGuestTotalMinor: number;  // not multiplied (food cost does not follow the calendar)
  addonsMinor: number;         // not multiplied
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
}
/**
 * Date multipliers apply to the hall + package base only. Per-guest catering
 * and add-ons are charged at face value — a Friday does not make dinner dearer.
 */
export function quoteBooking(input: QuoteInput): Quote {
  const pricing = datePricing(input.date, input.policy);
  const hallMinor = applyPct(Math.max(0, input.hallBaseMinor), pricing.combinedPct);
  const packageMinor = applyPct(Math.max(0, input.packageMinor), pricing.combinedPct);
  const extraGuests = Math.max(0, input.guests - Math.max(0, input.includedGuests));
  const perGuestTotalMinor = extraGuests * Math.max(0, input.perGuestMinor);
  const addonsMinor = input.addons.reduce((s, a) => s + addonTotal(a, input.guests), 0);
  const subtotalMinor = hallMinor + packageMinor + perGuestTotalMinor + addonsMinor;
  const discountPct = Math.min(90, Math.max(0, input.discountPct ?? 0));
  const discountMinor = applyPct(subtotalMinor, discountPct);
  return {
    pricing, hallMinor, packageMinor, extraGuests, perGuestTotalMinor, addonsMinor,
    subtotalMinor, discountMinor, totalMinor: subtotalMinor - discountMinor,
  };
}

// ---------- Deposit & installment schedule ----------
export interface ScheduleLine { seq: number; label: string; dueDate: string; amountMinor: number }
/** Split an amount into n near-equal parts; remainder goes to the first parts. */
export function splitAmount(totalMinor: number, count: number): number[] {
  const n = Math.max(1, Math.floor(count));
  const base = Math.floor(totalMinor / n);
  const remainder = totalMinor - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < remainder ? 1 : 0));
}
/**
 * Deposit up front (due on the booking date), the rest in monthly
 * installments — but never scheduled past 7 days before the event, so the
 * venue is fully paid before the wedding. Lines always sum to the total.
 */
export function depositSchedule(
  totalMinor: number, depositPct: number, bookingDate: string, eventDate: string, installments = 2,
): ScheduleLine[] {
  const pct = Math.min(100, Math.max(0, depositPct));
  const depositMinor = pct >= 100 ? totalMinor : applyPct(totalMinor, pct);
  const lines: ScheduleLine[] = [
    { seq: 1, label: 'عربون', dueDate: bookingDate, amountMinor: depositMinor },
  ];
  const remaining = totalMinor - depositMinor;
  if (remaining <= 0) return lines;
  const lastDue = addDays(eventDate, -7);
  const parts = splitAmount(remaining, Math.max(1, Math.floor(installments)));
  parts.forEach((amountMinor, i) => {
    const monthly = addMonthsClamped(bookingDate, i + 1);
    const dueDate = monthly > lastDue ? (lastDue < bookingDate ? bookingDate : lastDue) : monthly;
    lines.push({ seq: i + 2, label: parts.length === 1 ? 'الدفعة المتبقية' : `قسط ${i + 1}`, dueDate, amountMinor });
  });
  return lines;
}
export type InstallmentStatus = 'paid' | 'partial' | 'due' | 'overdue';
export function installmentStatus(amountMinor: number, paidMinor: number, dueDate: string, today: string): InstallmentStatus {
  if (paidMinor >= amountMinor) return 'paid';
  if (dueDate < today) return 'overdue';
  return paidMinor > 0 ? 'partial' : 'due';
}

// ---------- Cancellation refund tiers ----------
export interface RefundTier { minDaysBefore: number; refundPct: number }
export const DEFAULT_REFUND_TIERS: RefundTier[] = [
  { minDaysBefore: 90, refundPct: 100 },
  { minDaysBefore: 60, refundPct: 75 },
  { minDaysBefore: 30, refundPct: 50 },
  { minDaysBefore: 14, refundPct: 25 },
  { minDaysBefore: 0, refundPct: 0 },
];
export interface RefundQuote {
  daysBefore: number; refundPct: number; refundMinor: number; retainedMinor: number;
  tier: RefundTier;
}
/** Refund is a percentage of what was actually paid, by days before the event. */
export function refundQuote(
  paidMinor: number, eventDate: string, cancelDate: string, tiers: RefundTier[] = DEFAULT_REFUND_TIERS,
): RefundQuote {
  const daysBefore = diffDays(cancelDate, eventDate);
  const sorted = [...tiers].sort((a, b) => b.minDaysBefore - a.minDaysBefore);
  const tier = sorted.find((t) => daysBefore >= t.minDaysBefore) ?? { minDaysBefore: 0, refundPct: 0 };
  const refundMinor = daysBefore < 0 ? 0 : applyPct(Math.max(0, paidMinor), Math.min(100, Math.max(0, tier.refundPct)));
  return {
    daysBefore, refundPct: daysBefore < 0 ? 0 : tier.refundPct,
    refundMinor, retainedMinor: Math.max(0, paidMinor) - refundMinor, tier,
  };
}

// ---------- Vendor coordination timeline ----------
export interface TimelineTask { title: string; category: string; dueDate: string; dueTime: string; offsetDays: number }
const shiftTime = (hhmm: string, deltaMin: number): { time: string; dayDelta: number } => {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (h || 0) * 60 + (m || 0) + deltaMin;
  const dayDelta = Math.floor(total / 1440);
  const wrapped = ((total % 1440) + 1440) % 1440;
  return { time: `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`, dayDelta };
};
/**
 * Standard coordination checklist generated from the event date: vendor
 * confirmations weeks ahead, final count and payment a week ahead, and a
 * day-of run sheet anchored to the start time.
 */
export function generateTimeline(eventDate: string, startTime = '19:00'): TimelineTask[] {
  const before: [number, string, string][] = [
    [-30, 'تأكيد جميع المورّدين (تصوير، دي جي، زينة، ضيافة)', 'مورّدون'],
    [-21, 'مراجعة قائمة الضيوف الأولية مع العميل', 'عميل'],
    [-14, 'تأكيد برنامج الحفل وترتيب الفقرات', 'تنسيق'],
    [-7, 'العدد النهائي للضيوف وتثبيت الطاولات', 'تنسيق'],
    [-7, 'تحصيل الدفعة الأخيرة قبل المناسبة', 'دفعات'],
    [-3, 'تأكيد مواعيد وصول المورّدين يوم الحفل', 'مورّدون'],
    [-2, 'تجهيز توزيع القاعة والمخطط النهائي', 'قاعة'],
    [-1, 'فحص الإضاءة والصوت والتكييف', 'قاعة'],
  ];
  const tasks: TimelineTask[] = before.map(([offsetDays, title, category]) => ({
    title, category, dueDate: addDays(eventDate, offsetDays), dueTime: '10:00', offsetDays,
  }));
  const dayOf: [number, string, string][] = [
    [-360, 'بدء تجهيز القاعة والطاولات', 'قاعة'],
    [-240, 'وصول فريق الزينة والورد', 'مورّدون'],
    [-150, 'وصول الضيافة وتجهيز البوفيه', 'ضيافة'],
    [-90, 'وصول المصوّر وفريق الصوت والإضاءة', 'مورّدون'],
    [-45, 'فحص أخير للقاعة وغرفة العروسين', 'قاعة'],
    [-30, 'فتح الأبواب واستقبال الضيوف', 'استقبال'],
    [0, 'بدء الحفل', 'حفل'],
    [240, 'انتهاء الحفل وبدء الإخلاء والتنظيف', 'قاعة'],
  ];
  for (const [deltaMin, title, category] of dayOf) {
    const { time, dayDelta } = shiftTime(startTime, deltaMin);
    tasks.push({ title, category, dueDate: addDays(eventDate, dayDelta), dueTime: time, offsetDays: dayDelta });
  }
  return tasks.sort((a, b) => `${a.dueDate} ${a.dueTime}`.localeCompare(`${b.dueDate} ${b.dueTime}`));
}
export interface VendorArrival { name: string; category: string; arrivalOffsetMin: number }
export interface VendorSlot extends VendorArrival { arrivalDate: string; arrivalTime: string }
/** Day-of vendor arrival run sheet, sorted by arrival time. */
export function vendorRunSheet(eventDate: string, startTime: string, vendors: VendorArrival[]): VendorSlot[] {
  return vendors
    .map((v) => {
      const { time, dayDelta } = shiftTime(startTime, v.arrivalOffsetMin);
      return { ...v, arrivalDate: addDays(eventDate, dayDelta), arrivalTime: time };
    })
    .sort((a, b) => `${a.arrivalDate} ${a.arrivalTime}`.localeCompare(`${b.arrivalDate} ${b.arrivalTime}`));
}

// ---------- Revenue / dashboard summary ----------
export interface RevenueSummary {
  pipelineMinor: number;    // value of tentative+confirmed future bookings
  collectedMinor: number;
  outstandingMinor: number;
  overdueMinor: number;
  upcoming30: number;       // confirmed/tentative events in the next 30 days
  thisMonthEvents: number;
  confirmedCount: number;
  tentativeCount: number;
}
export function revenueSummary(
  bookings: { status: BookingStatus; date: string; totalMinor: number }[],
  installments: { amountMinor: number; paidMinor: number; dueDate: string; bookingStatus: BookingStatus }[],
  today: string,
): RevenueSummary {
  const live = bookings.filter((b) => b.status === 'tentative' || b.status === 'confirmed');
  let collectedMinor = 0; let outstandingMinor = 0; let overdueMinor = 0;
  for (const i of installments) {
    if (i.bookingStatus === 'cancelled') continue;
    collectedMinor += i.paidMinor;
    const owed = Math.max(0, i.amountMinor - i.paidMinor);
    outstandingMinor += owed;
    if (owed > 0 && i.dueDate < today) overdueMinor += owed;
  }
  return {
    pipelineMinor: live.filter((b) => b.date >= today).reduce((s, b) => s + b.totalMinor, 0),
    collectedMinor, outstandingMinor, overdueMinor,
    upcoming30: live.filter((b) => diffDays(today, b.date) >= 0 && diffDays(today, b.date) <= 30).length,
    thisMonthEvents: bookings.filter((b) => b.status !== 'cancelled' && b.date.slice(0, 7) === today.slice(0, 7)).length,
    confirmedCount: bookings.filter((b) => b.status === 'confirmed').length,
    tentativeCount: bookings.filter((b) => b.status === 'tentative').length,
  };
}

// ---------- CSV (UTF-8 BOM so Excel renders Arabic) ----------
export const csvCell = (v: string | number | null | undefined): string => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export const moneyAr = (minor: number, currency = 'ILS'): string => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency;
  return `${(minor / 100).toFixed(2)} ${symbol}`;
};
