# Contributing to Afrah

Thanks for helping build Arabic-first wedding and event venue tooling.

## Ground rules

- **Never commit real venue or client data.** No real names, phone numbers, bookings, payments, screenshots of real venues, production databases, or `.env` files. Demo/seed data must be clearly fictional.
- Keep the domain engine (`server/src/domain.ts`) pure and dependency-free; new business rules belong there with unit tests.
- Money is always integer minor units. Every tenant query must be scoped by `venue_id`.
- Double-booking prevention is sacred: any change to booking creation, rescheduling, or slot logic needs a conflict test.
- Notifications stay log-only unless a real WhatsApp/SMS provider integration is reviewed end-to-end — never claim a message was sent when it was only logged.
- Arabic-first UI: new strings in Arabic, RTL-safe layout, and update `README.ar.md` when features change.
- The public venue page must never expose client data — availability is booleans only.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

All three gates (typecheck, tests, build) must pass. Add tests for new domain rules and API behavior, including tenant-isolation cases for new endpoints.

## Pull requests

Small, focused PRs with a clear description of the venue problem being solved. By contributing you agree your work is licensed under MIT.
