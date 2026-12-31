# Security Policy

## Reporting a vulnerability

Please report security issues privately to the FutureMind Technologies maintainers (open a minimal issue asking for a private channel — do not post exploit details, credentials, or real client data publicly). We will acknowledge, investigate, and credit reporters who wish to be named.

## Deployment hardening

- Set a long random `JWT_SECRET` in production; the built-in default is for local development only.
- Disable the fictional demo seed (`SEED_DEMO=0`) or change the demo password before exposing an instance.
- Serve behind HTTPS (reverse proxy) — tokens and client phone numbers must never travel over plain HTTP on the public internet.
- Back up the SQLite database file (`DB_PATH`) regularly; it contains clients' names, phones, bookings and payments. Treat backups as sensitive personal data.
- Keep Node.js updated (≥22.5 required).

## Scope notes

Afrah stores venue, client contact, booking, payment, vendor and inquiry data. The public venue page (`/venue/:slug`) exposes only venue marketing info (halls, packages, add-ons, prices) and slot-availability booleans — never client names, booking details, or amounts. Public inquiries are rate-limited. Booking-summary QR codes encode the booking code and totals — an identifier, not a secret — so printed summaries should be handled like invoices. Notifications are log-only; no messages are sent by the software.
