import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { addDays, todayISO } from '../src/domain.js';

const db = openDb(':memory:');
seedDemo(db);
const server = createApp(db).listen(0);
let base = '';
before(() => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(() => server.close());

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(text); } catch { /* csv etc */ }
  return { status: res.status, data, text, headers: res.headers };
}
let token = '';
let hallId = 0; let packageId = 0; let addonId = 0; let clientId = 0; let bookingId = 0;
const eventDate = addDays(todayISO(), 120);

test('health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.app, 'afrah');
});
test('demo login + me', async () => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email: 'demo@afrah.app', password: 'demo1234' } });
  assert.equal(r.status, 200); token = r.data.token;
  assert.equal(r.data.venue.slug, 'yasmin-hall');
  const me = await call('/api/me', { token });
  assert.equal(me.data.venue.name, 'قاعة الياسمين للأفراح');
});
test('login rejects wrong password; protected routes need auth', async () => {
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'demo@afrah.app', password: 'wrong-pass' } })).status, 401);
  assert.equal((await call('/api/bookings')).status, 401);
  assert.equal((await call('/api/bookings', { token: 'bad.token.here' })).status, 401);
});
test('dashboard reflects seed', async () => {
  const r = await call('/api/dashboard', { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.totalBookings, 7);
  assert.equal(r.data.totalClients, 6);
  assert.ok(r.data.revenue.pipelineMinor > 0);
  assert.ok(r.data.revenue.collectedMinor > 0);
  assert.equal(r.data.statusCounts.confirmed, 4);
  assert.equal(r.data.newInquiries, 2);
  assert.ok(Array.isArray(r.data.upcoming));
});
test('seed catalogs: halls, packages, addons, vendors', async () => {
  const halls = await call('/api/halls', { token });
  assert.equal(halls.data.halls.length, 3);
  hallId = halls.data.halls.find((h: any) => h.name.includes('الكبرى')).id;
  const packages = await call('/api/packages', { token });
  assert.equal(packages.data.packages.length, 3);
  packageId = packages.data.packages.find((p: any) => p.name.includes('كلاسيكية')).id;
  const addons = await call('/api/addons', { token });
  assert.equal(addons.data.addons.length, 6);
  addonId = addons.data.addons[0].id;
  const vendors = await call('/api/vendors', { token });
  assert.equal(vendors.data.vendors.length, 5);
});
test('clients search is arabic-normalized; duplicate phone rejected', async () => {
  const r = await call(`/api/clients?q=${encodeURIComponent('احمد الخطيب')}`, { token });
  assert.equal(r.data.clients.length, 1);
  const dup = await call('/api/clients', { method: 'POST', token, body: { name: 'آخر', phone: '+970599111001' } });
  assert.equal(dup.status, 409);
  const c = await call('/api/clients', { method: 'POST', token, body: { name: 'عميل اختبار', partnerName: 'شريكة اختبار', phone: '0599222001' } });
  assert.equal(c.status, 201); clientId = c.data.client.id;
});
test('quote applies date pricing and reports capacity + availability', async () => {
  const r = await call('/api/quote', {
    method: 'POST', token,
    body: { hallId, packageId, date: eventDate, slot: 'evening', guests: 300, layout: 'banquet', addons: [{ addonId, qty: 1 }] },
  });
  assert.equal(r.status, 200);
  assert.ok(r.data.quote.totalMinor > 0);
  assert.equal(r.data.capacity.ok, true);
  assert.equal(r.data.available, true);
  assert.equal(r.data.tables, 30);
  const over = await call('/api/quote', {
    method: 'POST', token,
    body: { hallId, packageId, date: eventDate, slot: 'evening', guests: 900, layout: 'banquet' },
  });
  assert.equal(over.data.capacity.ok, false);
  assert.equal(over.data.capacity.reason, 'over_capacity');
});
test('create booking: code, deposit schedule, timeline tasks, notification logged', async () => {
  const r = await call('/api/bookings', {
    method: 'POST', token,
    body: {
      clientId, hallId, packageId, date: eventDate, slot: 'evening', guests: 300,
      layout: 'banquet', eventType: 'زفاف', status: 'confirmed', installments: 2,
      addons: [{ addonId, qty: 1 }],
    },
  });
  assert.equal(r.status, 201);
  bookingId = r.data.booking.id;
  assert.match(r.data.booking.code, /^AF-/);
  assert.equal(r.data.booking.installments.length, 3); // deposit + 2
  const sum = r.data.booking.installments.reduce((s: number, i: any) => s + i.amount_minor, 0);
  assert.equal(sum, r.data.booking.total_minor);
  assert.equal(r.data.booking.installments[0].label, 'عربون');
  assert.ok(r.data.booking.tasksTotal >= 14);
  const notes = await call('/api/notifications', { token });
  assert.ok(notes.data.notifications.some((n: any) => n.template === 'booking_created' && n.status === 'logged'));
});
test('double-booking is prevented; other slot and full_day rules hold', async () => {
  const clash = await call('/api/bookings', {
    method: 'POST', token,
    body: { clientId, hallId, packageId, date: eventDate, slot: 'evening', guests: 300 },
  });
  assert.equal(clash.status, 409);
  assert.equal(clash.data.reason, 'double_booking');
  const fullDay = await call('/api/bookings', {
    method: 'POST', token,
    body: { clientId, hallId, packageId, date: eventDate, slot: 'full_day', guests: 300 },
  });
  assert.equal(fullDay.status, 409);
  const morning = await call('/api/quote', {
    method: 'POST', token, body: { hallId, date: eventDate, slot: 'morning', guests: 300 },
  });
  assert.equal(morning.data.available, true);
  assert.deepEqual(morning.data.freeSlots, ['morning', 'afternoon']);
});
test('over-capacity booking rejected', async () => {
  const r = await call('/api/bookings', {
    method: 'POST', token,
    body: { clientId, hallId, packageId, date: addDays(eventDate, 7), slot: 'evening', guests: 5000 },
  });
  assert.equal(r.status, 400);
  assert.equal(r.data.reason, 'over_capacity');
});
test('booking detail, summary QR, run sheet', async () => {
  const d = await call(`/api/bookings/${bookingId}`, { token });
  assert.equal(d.status, 200);
  assert.equal(d.data.addons.length, 1);
  assert.ok(d.data.tasks.length >= 14);
  const s = await call(`/api/bookings/${bookingId}/summary`, { token });
  assert.ok(String(s.data.qr).startsWith('data:image/png'));
  assert.ok(String(s.data.qrText).includes(d.data.booking.code));
  const rs = await call(`/api/bookings/${bookingId}/run-sheet`, { token });
  assert.ok(rs.data.timeline.length >= 14);
});
test('payment allocates installments FIFO, receipt QR, overpay rejected', async () => {
  const detail = await call(`/api/bookings/${bookingId}`, { token });
  const deposit = detail.data.booking.installments[0].amount_minor;
  const pay = await call(`/api/bookings/${bookingId}/payments`, {
    method: 'POST', token, body: { amountMinor: deposit, method: 'cash' },
  });
  assert.equal(pay.status, 201);
  assert.ok(String(pay.data.qr).startsWith('data:image/png'));
  assert.equal(pay.data.booking.installments[0].status, 'paid');
  assert.equal(pay.data.booking.paidMinor, deposit);
  const over = await call(`/api/bookings/${bookingId}/payments`, {
    method: 'POST', token, body: { amountMinor: 999999999 },
  });
  assert.equal(over.status, 400);
  const receipt = await call(`/api/payments/${pay.data.payment.id}/receipt`, { token });
  assert.equal(receipt.status, 200);
  assert.equal(receipt.data.payment.receipt_code, pay.data.payment.receipt_code);
});
test('tasks checklist toggle + add', async () => {
  const d = await call(`/api/bookings/${bookingId}`, { token });
  const task = d.data.tasks[0];
  const toggled = await call(`/api/tasks/${task.id}`, { method: 'PATCH', token, body: { done: true } });
  assert.equal(toggled.data.task.done, 1);
  const added = await call(`/api/bookings/${bookingId}/tasks`, {
    method: 'POST', token, body: { title: 'مهمة اختبار', dueDate: eventDate },
  });
  assert.equal(added.status, 201);
  const del = await call(`/api/tasks/${added.data.task.id}`, { method: 'DELETE', token });
  assert.equal(del.status, 200);
});
test('vendor assignment per booking + duplicate rejected', async () => {
  const vendors = await call('/api/vendors', { token });
  const vendorId = vendors.data.vendors[0].id;
  const add = await call(`/api/bookings/${bookingId}/vendors`, {
    method: 'POST', token, body: { vendorId, arrivalTime: '16:00', status: 'confirmed' },
  });
  assert.equal(add.status, 201);
  const dup = await call(`/api/bookings/${bookingId}/vendors`, { method: 'POST', token, body: { vendorId } });
  assert.equal(dup.status, 409);
  const rs = await call(`/api/bookings/${bookingId}/run-sheet`, { token });
  assert.equal(rs.data.vendors.length, 1);
  assert.equal(rs.data.vendors[0].arrivalTime, '16:00');
});
test('reschedule re-checks conflict and reprices', async () => {
  const other = await call('/api/bookings', {
    method: 'POST', token,
    body: { clientId, hallId, packageId, date: addDays(eventDate, 14), slot: 'evening', guests: 250 },
  });
  assert.equal(other.status, 201);
  const clash = await call(`/api/bookings/${other.data.booking.id}`, {
    method: 'PATCH', token, body: { date: eventDate, slot: 'evening' },
  });
  assert.equal(clash.status, 409);
  const moved = await call(`/api/bookings/${other.data.booking.id}`, {
    method: 'PATCH', token, body: { date: addDays(eventDate, 28), guests: 260 },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.booking.date, addDays(eventDate, 28));
  assert.equal(moved.data.booking.guests, 260);
  // cancel the extra booking far ahead: full refund of anything paid (nothing paid)
  const cancel = await call(`/api/bookings/${other.data.booking.id}/cancel`, {
    method: 'POST', token, body: { reason: 'تغيّرت الخطط' },
  });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.booking.status, 'cancelled');
  assert.equal(cancel.data.refund.refundPct, 100);
});
test('cancellation refund preview + cancel frees the slot', async () => {
  const soon = addDays(todayISO(), 20); // 20 days ahead -> 25% tier
  const created = await call('/api/bookings', {
    method: 'POST', token,
    body: { clientId, hallId, packageId, date: soon, slot: 'morning', guests: 250, status: 'confirmed' },
  });
  // a seed booking may hold that morning in another hall only; grand hall morning is free unless clash
  assert.equal(created.status, 201);
  const id = created.data.booking.id;
  const deposit = created.data.booking.installments[0].amount_minor;
  await call(`/api/bookings/${id}/payments`, { method: 'POST', token, body: { amountMinor: deposit } });
  const preview = await call(`/api/bookings/${id}/refund-preview`, { token });
  assert.equal(preview.data.refund.refundPct, 25);
  assert.equal(preview.data.refund.refundMinor, Math.round(deposit * 0.25));
  const cancel = await call(`/api/bookings/${id}/cancel`, { method: 'POST', token, body: { reason: 'ظروف عائلية' } });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.booking.refund_minor, preview.data.refund.refundMinor);
  const again = await call(`/api/bookings/${id}/cancel`, { method: 'POST', token, body: {} });
  assert.equal(again.status, 400);
  const avail = await call(`/api/availability?hallId=${hallId}&date=${soon}`, { token });
  assert.ok(avail.data.freeSlots.includes('morning'));
});
test('status transitions enforced', async () => {
  const bad = await call(`/api/bookings/${bookingId}`, { method: 'PATCH', token, body: { status: 'tentative' } });
  assert.equal(bad.status, 200); // confirmed -> tentative is allowed (hold again)
  const back = await call(`/api/bookings/${bookingId}`, { method: 'PATCH', token, body: { status: 'confirmed' } });
  assert.equal(back.status, 200);
  const skip = await call('/api/bookings', {
    method: 'POST', token,
    body: { clientId, hallId, packageId, date: addDays(eventDate, 40), slot: 'evening', guests: 250 },
  });
  const invalid = await call(`/api/bookings/${skip.data.booking.id}`, { method: 'PATCH', token, body: { status: 'completed' } });
  assert.equal(invalid.status, 400); // tentative cannot jump to completed
});
test('public venue page: info, availability booleans, inquiry flow', async () => {
  const pub = await call('/api/public/yasmin-hall');
  assert.equal(pub.status, 200);
  assert.equal(pub.data.venue.name, 'قاعة الياسمين للأفراح');
  assert.equal(pub.data.halls.length, 3);
  assert.ok(!JSON.stringify(pub.data).includes('0599111001')); // no client data leaks
  const avail = await call(`/api/public/yasmin-hall/availability?hallId=${hallId}&date=${eventDate}`);
  assert.deepEqual(avail.data.freeSlots, ['morning', 'afternoon']);
  const inq = await call('/api/public/yasmin-hall/inquiry', {
    method: 'POST',
    body: { name: 'زائرة اختبار', phone: '0599333001', date: addDays(todayISO(), 60), slot: 'evening', guests: 300, hallId, message: 'استفسار اختبار' },
  });
  assert.equal(inq.status, 201);
  assert.equal(inq.data.available, true);
  const badPhone = await call('/api/public/yasmin-hall/inquiry', {
    method: 'POST', body: { name: 'x', phone: '123' },
  });
  assert.equal(badPhone.status, 400);
  assert.equal((await call('/api/public/no-such-venue')).status, 404);
});
test('inquiries list, convert to client, status update', async () => {
  const list = await call('/api/inquiries?status=new', { token });
  assert.ok(list.data.inquiries.length >= 3);
  const target = list.data.inquiries.find((i: any) => i.name === 'زائرة اختبار');
  const converted = await call(`/api/inquiries/${target.id}/convert`, { method: 'POST', token, body: {} });
  assert.equal(converted.status, 200);
  assert.equal(converted.data.client.name, 'زائرة اختبار');
  assert.equal(converted.data.inquiry.status, 'converted');
});
test('csv reports carry UTF-8 BOM and arabic headers', async () => {
  for (const name of ['bookings', 'payments', 'clients', 'inquiries']) {
    const res = await fetch(`${base}/api/reports/${name}.csv`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200, name);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], name);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
  }
  const bookings = await call('/api/reports/bookings.csv', { token });
  assert.ok(bookings.text.includes('AF-DEMO01'));
});
test('venue settings update pricing policy', async () => {
  const r = await call('/api/venue', {
    method: 'PATCH', token, body: { weekendPct: 120, depositPct: 25 },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.venue.weekendPct, 120);
  assert.equal(r.data.venue.depositPct, 25);
  const restore = await call('/api/venue', { method: 'PATCH', token, body: { weekendPct: 125, depositPct: 30 } });
  assert.equal(restore.data.venue.weekendPct, 125);
});
test('tenant isolation: second venue sees none of the first venue data', async () => {
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { venueName: 'قاعة أخرى', slug: 'other-hall', city: 'نابلس', name: 'مالك آخر', email: 'other@afrah.app', password: 'password123' },
  });
  assert.equal(reg.status, 201);
  const t2 = reg.data.token;
  assert.equal((await call('/api/bookings', { token: t2 })).data.bookings.length, 0);
  assert.equal((await call('/api/clients', { token: t2 })).data.clients.length, 0);
  assert.equal((await call('/api/halls', { token: t2 })).data.halls.length, 0);
  assert.equal((await call(`/api/bookings/${bookingId}`, { token: t2 })).status, 404);
  assert.equal((await call(`/api/clients/${clientId}`, { token: t2 })).status, 404);
  const dupSlug = await call('/api/auth/register', {
    method: 'POST',
    body: { venueName: 'نسخة', slug: 'yasmin-hall', name: 'x', email: 'x2@afrah.app', password: 'password123' },
  });
  assert.equal(dupSlug.status, 409);
});
test('audit log records actions', async () => {
  const r = await call('/api/audit', { token });
  assert.ok(r.data.audit.some((a: any) => a.action === 'booking.create'));
  assert.ok(r.data.audit.some((a: any) => a.action === 'payment.create'));
});
test('seed is idempotent', async () => {
  assert.equal(seedDemo(db), false);
  const dash = await call('/api/dashboard', { token });
  assert.equal(dash.data.totalClients, 8); // 6 seed + test client + converted inquiry
});
