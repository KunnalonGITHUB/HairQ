# HairQ Superadmin Panel

A separate admin area at `/superadmin` for managing salon owners, subscriptions and feature access.

## Granting access

Superadmins are Firebase Auth accounts listed in the `platformAdmins/{uid}` collection with `active: true`. Salon-owner accounts can't sign in here, and superadmin accounts can't open the owner console.

```bash
# Creates the account if needed (SUPERADMIN_PASSWORD, or a printed one-time password)
node --env-file=.env.local scripts/create-superadmin.mjs admin@yourcompany.com "Admin Name"
# Remove access
node --env-file=.env.local scripts/create-superadmin.mjs admin@yourcompany.com --revoke
```

Use an email that isn't a salon owner's. Sign in at `/superadmin/login`. Sessions last 8 hours, use their own `hq_superadmin_session` cookie, and are checked against `platformAdmins` on every request.

## Data (new collections only)

| Path | Contents |
| --- | --- |
| `platformSalons/{salonId}` | `adminStatus` (active/deactivated/removed), `subscription`, `disabledFeatures` |
| `platformPayments/{auto}` | One entry per assign, change or extend, with the amount received. Total revenue is the sum of these amounts. |
| `platformAdmins/{uid}` | The superadmin allowlist |
| `_meta/platform` | `launchedAt`: the time the first superadmin signed in, or the time the script ran |

Existing salon documents and tenant data are not rewritten. Removing an owner disables their Firebase sign-in, and Restore turns it back on. No salon data is deleted.

## Subscription rules

- **Plans:** 1–12 calendar months, or a 7-day free trial.
- **Salons created before `launchedAt`:** show as "No plan (legacy)" and keep full access until a plan is assigned.
- **Salons created after `launchedAt`:** get an automatic 7-day trial starting on their signup date.
- **Pause:** saves the remaining time. Resume sets expiry to the resume time plus the saved time. A salon has no access while paused.
- **Extend:**
  - running plan: time is added to the current expiry date
  - expired plan: time is added starting from today
  - paused plan: time is added to the saved time
- **Change plan:** starts a new term today.
- **Cancel:** ends access immediately.
- **Access ends automatically** when a plan expires, is paused or cancelled, or the salon is deactivated or removed:
  - the owner console shows a locked screen
  - owner APIs return 403 `subscription_inactive`
  - customers can't join the queue, book, subscribe to push, or open the website
  - push delivery stops
  - existing ticket and booking links still open

## Features

The catalogue is in `src/lib/platform/features.ts`. Every feature is ON unless a superadmin switches it off. A feature added to the catalogue later is therefore ON for every salon.

| Feature | Blocked when OFF |
| --- | --- |
| Live queue | `/dashboard/queue`, `/api/owner/queue*`, `/s/[slug]/join`, public queue join |
| Online bookings | `/dashboard/bookings`, `/api/owner/bookings*`, `/s/[slug]/book`, public slots and booking |
| Customer CRM | `/dashboard/customers`. Writes to `/api/owner/customers*`. Reads stay open while Audience & campaigns is ON. |
| Audience & campaigns | `/dashboard/audience`, `/dashboard/notifications`, `/api/owner/campaigns` |
| Push notifications | New device subscriptions and all web-push delivery |
| Analytics | `/dashboard/analytics`. The summary API stays open because the main Dashboard uses it. |
| Staff management | `/dashboard/staff` and staff writes. The staff list stays readable for the Services screen. |
| Salon website | `/site/[slug]` |
| QR code | `/api/owner/qr` |

Dashboard, Services, Salon Settings and the customer app home are core and always on. The owner menu hides features that are OFF. Opening an OFF feature's page directly shows a "turned off" notice.

## Where existing code calls the panel

- `src/lib/api-helpers.ts`: `withOwner` calls `ownerApiDenial` (one check for every owner API)
- `src/app/dashboard/layout.tsx`: locked screen, trial or expiry notice, feature gate
- `src/components/owner/shell.tsx`: optional `hiddenHrefs` prop
- public queue, book and notify routes, and `src/lib/web-push.ts`: one feature check each
- `src/app/s/[slug]/join`, `src/app/s/[slug]/book` and `src/app/site/[slug]` pages: a "Not available" notice
