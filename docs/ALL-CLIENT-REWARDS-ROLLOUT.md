# All-client import and delivery-based rewards

Operations → Customers → **Import all Aarla clients**, or Operations → Rewards → **All Aarla clients**. An authenticated owner starts the batch once with **Import all clients & points**. This action installs only the checksum-pinned additive client-import migration, scans native customer records and processes ordinary retail orders. There is no roster download/upload or approval for each ordinary order. Staff can read the lists; batch mutations remain owner-only and use the existing named Operations audit.

The screen saves its contact-scan cursor and a durable per-customer queue. Pause stops after the current request. Resume reads saved progress; exact completed customers are skipped. A customer import creates/reuses an account, stages orders, authorises eligible allocations and saves its receipt in one transaction. Incomplete provider history, identity collisions and changed owner-reviewed orders remain exceptions, with an error/reason instead of a fabricated zero. Retrying errors does not repeat completed accounts or grants. Native API reads and password hashing occur outside database transactions. Read-only provider throttling uses bounded backoff; capacity/time-budget pauses return the client to the durable queue and the open screen waits before resuming, without marking it as a failed zero-point import. No email, WhatsApp, coupon, password verification or invitation is sent by importing.

## Contact inventory

All native clients are recorded, including non-buyers and missing contacts. Valid primary emails prepare a login or reuse its existing active account without changing passwords, profiles or ownership. No-email clients retain a native-ID rewards wallet and a flagged contact record; no fabricated email/login is created. The existing primary-phone / own-name address matching rules are reused. An address recipient's number is not assumed to be the customer's. Missing/invalid email and missing/unconfirmed phone are separate flags. Missing contacts, business holds and errors can be filtered, paginated and exported completely as formula-safe CSV.

## Retail allocation and business holds

The existing rate is unchanged: ₹50 eligible discounted merchandise excluding GST, shipping and gift cards gives one point, with fractional spend carried across orders. Customer lifetime spending is used only to identify large accounts, never as the earning basis. Known owner-identified business customers, explicit business tags/company details, non-INR histories and lifetime totals of at least ₹25,000 are held separately. The cutoff is chosen once for the batch. A large individual order also remains a business-review exception.

Normal paid retail purchases can use verified native current merchandise totals even when an old draft/manual order has zero legacy line amounts, no catalogue variant or no payment-transaction timestamp. Current subtotal and tax/shipping-tax evidence determine retained net spend; incomplete pagination, edited gift-card evidence and inconsistent totals remain exceptions. Unpaid, test, cancelled, wholesale/custom and GYVFT reward/benefit-code orders remain excluded. Partial refunds use retained native merchandise totals. Existing manual deductions, used/reserved/expired balances and owner decisions are preserved; the full global opening grant is not invoked.

## Delivery hold

**New bulk allocations and new daily allocations mature 14 full days after confirmed delivery. Fulfilled is not delivered.** Every active successful fulfillment must have a valid delivery timestamp, and the order must be fully fulfilled; the latest timestamp starts the hold. Fulfillment dates, update dates and pickup status never substitute for delivery evidence. Historic orders without confirmed delivery stay pending indefinitely until proof appears. Pending point amounts are visible in both customer reports and individual order explanations.

Already-issued legacy credits keep their original clock, including their saved manual deductions. The code remains compatible with the older schema before activation, using the old clock only for legacy records. A future internal date represents unknown delivery in the existing lot engine; customer/Operations explanations mask it and show “Awaiting delivery confirmation”, without displaying that internal date.

## Scheduled work

Vercel cron definitions:

| IST time, daily | Route | Purpose |
| --- | --- | --- |
| 09:15 | `/api/cron/rewards` | Resume native order updates and reconcile existing balances/coupons. Opted-in client earnings can run while redemption remains off. |
| 09:30 | `/api/cron/reward-deliveries` | Refresh pending delivery evidence, retain genuine review holds, reconcile matured balances. |
| 09:45 | `/api/cron/client-import` | Continue unfinished clients after the contact inventory is complete. |

This is a daily eligibility scan, not a job that sleeps for fourteen days. Existing `CRON_SECRET` authenticates all jobs; missing/incorrect credentials return 401. The screen explicitly warns when it is absent. Deployment does not activate the batch, run migrations or change live balances. Programme/redemption settings are not automatically enabled. Workers have bounded provider-page and time budgets with saved checkpoints/fair oldest-first delivery checks; large backlogs may take multiple passes. Owners can resume the import from the panel. Errors remain visible and do not count as successful zero-point imports.

## Validation and access boundary

Tests exercise the real SQL earning engine on a dedicated localhost fixture: pending nonzero retail allocation, no-email contacts, account reuse, business separation, retry idempotency, delivery maturity, retained manual removals and daily new-order allocation. Unit checks cover contact evidence, money/tax exclusions, strict delivery clocks, private additive migration pinning and owner-only writes. Browser checks cover a single batch action, interrupted-request recovery, missing-contact CSV export and mobile layout. All new native GraphQL operations are validated against Shopify Admin 2026-10.

The connected GYVFT app currently exposes gift request/draft tools, not Operations customer/reward import writes. Deploying this workflow is distinct from executing the live batch. The final live start uses the owner's authenticated Operations session; no production import should be claimed from source inspection or deployment alone.
