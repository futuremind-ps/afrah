# Afrah · أفراح 💍

[![CI](https://github.com/futuremind-ps/afrah/actions/workflows/ci.yml/badge.svg)](https://github.com/futuremind-ps/afrah/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-gold.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D22.5-green.svg)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue.svg)](https://www.typescriptlang.org)

**The Arabic-first wedding & event venue manager. Halls, packages, deposits and vendor timelines without double-bookings.**

Most venue software assumes card payments, English dashboards and a flat price all year. Wedding halls across Palestine and MENA run on cash deposits, phone inquiries, a brutal summer season where Fridays cost more than Tuesdays in February, and a notebook that decides who gets the hall. Afrah is built for that reality: an Arabic RTL dashboard for the venue, a public page (`/venue/your-slug`) where couples check dates and send inquiries, and pricing that knows what a peak-season Friday is worth.

FutureMind flagship · [العربية](README.ar.md)

## Features

- **No double-bookings, ever** — a hall + date + slot (morning / afternoon / evening / full day) can be held once; a full-day booking blocks every slot, tentative holds block too, and cancelling frees the date instantly. Rescheduling re-checks conflicts and reprices.
- **Date pricing** — weekend and season multipliers (peak / regular / low months, all configurable per venue) stack multiplicatively on the hall + package base. Per-guest catering and add-ons stay at face value — a Friday does not make dinner dearer.
- **Capacity & layout** — hall capacity is the banquet maximum; theatre (×1.25), mixed (×0.85) and standing (×1.4) layouts derive their own limits, with minimum-guest rules, table counts and a staffing rule of thumb.
- **Packages with add-ons** — flat package price covering N guests, per-guest charge beyond that, and a catalog of add-ons (fixed or per-guest: flowers, LED screen, zaffa band, valet, sweets corner…).
- **Deposit & installments** — configurable deposit percentage due at booking, the rest in monthly installments that are never scheduled past 7 days before the event. Payments allocate FIFO across installments with printable QR receipts.
- **Cancellation refunds by tier** — 90+ days before: 100% of what was paid · 60+: 75% · 30+: 50% · 14+: 25% · under 14: 0%. Preview before you cancel; the refund amount is recorded (paying it back happens outside the system).
- **Vendor coordination timeline** — every booking generates a checklist from the event date: vendor confirmations 30 days out, final guest count and last payment 7 days out, and a day-of run sheet anchored to the start time. Assign photographers, DJs and decorators per booking with arrival times.
- **Public venue page** `/venue/:slug` — halls, packages and add-ons with prices, live slot-availability booleans (never who booked), and a date inquiry form. Inquiries land in the dashboard and convert to clients in one click. Rate-limited, no private data.
- **Calendar + list** — month calendar of events, searchable booking list, printable booking summary with QR.
- **Money, honestly** — integer minor units everywhere, pipeline value of upcoming bookings, collected vs outstanding vs overdue, monthly outlook, CSV reports with UTF-8 BOM so Excel renders Arabic.
- **Arabic-first** — full RTL UI, Arabic-normalized search (`احمد` finds `أحمد`, ة/ه, ي/ى, diacritics, tatweel, Arabic-Indic digits), Palestinian/MENA phone normalization.
- **Notifications, log-only** — booking/payment/cancellation/inquiry events are recorded through a channel abstraction. Afrah **never sends messages** and never claims to; a WhatsApp Business/SMS provider can plug into the same shape later. Audit log included.
- **Multi-tenant** — every query scoped by `venue_id`; scrypt password hashing, HS256 signed tokens.
- **PWA** — installable, elegant gold/rose identity, mobile bottom navigation, print styles for booking summaries and receipts.

## The domain engine

All business rules live in a pure, dependency-free module — [`server/src/domain.ts`](server/src/domain.ts) — unit-tested without a database or HTTP:

- Slot overlap + double-booking prevention + free-slot derivation; booking status transitions
- Weekend/season date pricing with stacking multipliers
- Layout capacity factors and capacity checks; tables/staff estimates
- Package costing with per-guest overage and add-ons; discount handling
- Deposit + installment schedules (remainder split, month-end clamp, event−7d cap)
- Cancellation refund tiers by days-before
- Vendor coordination timeline + day-of arrival run sheet (midnight wrap included)
- Revenue: pipeline/collected/outstanding/overdue, upcoming buckets
- Arabic normalization, phone normalization, slug rules, booking codes, CSV BOM

## Quickstart

Requires Node ≥ 22.5 (uses the built-in `node:sqlite`).

```bash
npm install
npm run dev        # API on :4000, web on :5173 (proxied)
```

Production:

```bash
npm run build
JWT_SECRET=$(openssl rand -hex 32) npm start
# or: docker compose up --build
```

## Demo

On an empty database Afrah seeds a **fictional** demo venue — «قاعة الياسمين للأفراح» (`yasmin-hall`) with 3 halls, 3 packages, add-ons, vendors, clients, bookings across statuses, payments and inquiries. Every name, phone and amount is invented.

- Dashboard: `demo@afrah.app` / `demo1234`
- Public page: `/venue/yasmin-hall`

Disable with `SEED_DEMO=0` (and always change the demo password / disable the seed before exposing an instance).

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `DB_PATH` | `data/afrah.db` | SQLite database file |
| `JWT_SECRET` | dev default | **Set a long random value in production** |
| `SEED_DEMO` | `1` | `0` disables the fictional demo seed |

## Stack

React 19 + Vite + TypeScript (strict), Express 4, SQLite via `node:sqlite` (WAL, foreign keys, migrations), scrypt + HS256 auth, PWA manifest + service worker. One `npm install`, no external services.

## Tests

```bash
npm run typecheck
npm test           # domain unit tests + API integration tests
npm run build
```

## Honest limitations

- **Notifications are log-only.** Nothing is sent to clients — no WhatsApp, SMS or email. The log shows exactly what *would* be sent.
- **Refunds are recorded, not paid.** Afrah computes and stores the refund amount; returning money happens outside the system.
- **No online payments.** Payments are recorded manually (cash / transfer / card / cheque as labels); there is no payment gateway.
- **Refund tiers are fixed** in this version (the percentages above); pricing multipliers and the deposit percentage are configurable, the tiers are not yet.
- **One owner account per venue** in practice — roles exist in the schema but there is no staff invitation UI or permission matrix yet.
- **Inquiries don't hold dates.** Only a booking (tentative or confirmed) blocks a slot; an inquiry is a lead, not a reservation, and the public page says so.
- **No contract/e-signature, seating-plan editor, or multi-day events** — a booking is one hall, one date, one slot.
- **SQLite single-file storage** suits one venue (or a small group); it is not built for horizontal scaling.

## License

MIT © 2026 FutureMind Technologies
