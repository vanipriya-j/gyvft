# The first 20 customers: invitations, welcome emails and tracking

## Owner steps

1. Deploy this release. New Operations account invitations last seven days, remain single-use and show the exact expiry in the email. Existing already-issued links retain their original expiry. Ordinary Forgot password links remain one hour. Expired-link errors offer **Send a new link**.
2. Open `/setup/onboarding`, enter your existing Operations secret, check status, review the linked SQL and approve the filled **Apply welcome emails and tracking update** button. It creates two new private tables only. It does not alter, delete or backfill customer, password, gift or reward records, send mail, import points, or apply other pending migrations. This SQL remains excluded from generic customer setup.
3. For delivery/open/click reports, add a Resend webhook at `https://www.gyvft.com/api/webhooks/resend`. Select email.sent, email.delivered, email.delivery_delayed, email.bounced, email.complained, email.failed, email.suppressed, email.opened and email.clicked. Put its signing secret in Vercel as `RESEND_WEBHOOK_SECRET` and redeploy. Do not share that secret in chat. Open/click reports also require the sending domain's Resend tracking settings. Tracking cannot reconstruct old events.
4. In Operations → Customers, send each prepared customer's setup email. Send WhatsApp message 2 after that action. The WhatsApp messages here are manual copy, not a provider integration.
5. When a customer completes setup, the app queues two welcome emails exactly once: Aarla Rewards and GYVFT. New public signups use the same welcome queue. Opening Operations, creating an account through Ops, or applying setup SQL does not send them. Demo accounts are excluded. These emails do not allocate or promise a joining bonus, calculate rewards, mint coupons, or verify/bind a wallet.
6. Watch Operations → Analytics & conversions → Invitations & onboarding. Use **Welcome email recovery → Retry due welcome emails** for a bounded recovery batch if needed. The dedicated customer-onboarding cron also recovers due welcomes.

## 1. WhatsApp: introduction

Hi [Name]! Meet **GYVFT by Aarla** 🎁—a little home for your people, important days and thoughtful gifts.

It’s also where you’ll find **Aarla Rewards**: your available points, redemption history and an ongoing personal **5% shopping benefit**.

We’d love you to be among the first to try it. I’ll send your invitation shortly!

https://www.gyvft.com/?utm_source=whatsapp&utm_medium=message&utm_campaign=aarla_gyvft_beta_20

## 2. WhatsApp: account setup for the 20 prepared accounts

Hi [Name], your **GYVFT invitation** is in your email 🎁

Open the email from **GYVFT by Aarla**, tap **Set up my GYVFT account**, and choose your password. Your invitation is valid for seven days.

Use **[their invited email]** to sign in so you enter the account we’ve prepared for you. You can then connect your Aarla Rewards and explore GYVFT at your own pace.

Can’t find the email? Check Spam or Promotions, or reply here and we’ll help.

This wording is for existing prepared accounts. For someone without a prepared account, use https://www.gyvft.com/account/login?mode=signup instead; do not tell a prepared customer to create another account.

## 3–4. Automatic welcome emails

The exact text and HTML templates are in `src/lib/customer/welcome-email.ts`. They are saved to each queued delivery at account setup, so retries retain the same message and provider idempotency key.

### Aarla Rewards welcome

Subject: **Welcome to Aarla Rewards — your GYVFT connection**

Your GYVFT account is ready. It is also your home for Aarla rewards and shopping benefits.

- Open Rewards and verify your email to securely connect your Aarla rewards. Use the same email address you use for Aarla orders.
- See your confirmed points, pending rewards and redemption history. Your account shows the balance and benefits currently available to you.
- Shopping at Aarla? Start from GYVFT to get your personal 5% saving. The benefit is available on future shopping visits too; each single-use code lasts 24 hours.
- Choose either a rewards redemption or a discount for an order. They cannot be combined. Redemption is limited to 25% of eligible order value, and orders using reward redemptions do not earn points.

**Open Aarla Rewards:** https://www.gyvft.com/account/rewards

Your Rewards page shows what is confirmed and available, so you can choose the benefit that works for your next order.

Need a hand? Reply to this email.

GYVFT by Aarla · Your story. Our telling.

### GYVFT welcome

Subject: **Welcome to GYVFT. Make every important day special.**

A thoughtful gift starts with what matters to you. GYVFT brings your people, plans and gifts together—with Aarla to help when you need it.

- **Your people:** keep useful details, likes, dislikes and gift ideas in one place.
- **Your occasions:** keep track of the days and celebrations that matter—including your own.
- **Circles:** bring family, friends, teams or communities together around shared occasions.
- **Thoughtful gifts:** share a requirement for one person, a celebration, return gifts or a team. Aarla can curate options for your brief and budget.
- **Your gift workspace:** compare options and images, discuss details, review quotes and artwork, and follow the next steps through payment and delivery.
- **Aarla benefits:** find your rewards and redemption history, or shop at Aarla with your ongoing personal 5% saving. Rewards and discounts are separate choices.

**Open My GYVFT:** https://www.gyvft.com/account

Start with one person or one occasion. You do not need to place an order to make yourself at home.

Need a hand? Reply to this email.

GYVFT by Aarla · Your story. Our telling.

## Interpreting drop-off

The invitation funnel counts distinct customers in the same selected cohort: invitation accepted by provider → confirmed delivery → reported open/click → completed account setup → first successful sign-in → first recorded next step. Setup/login/action counts are restricted to invited customers; direct public signups are counted separately. Open/click rates are not evidence that a human read the email: mail privacy tools and security scanners affect both. Missing delivery/open data is unknown, not a failure. The per-customer table distinguishes ready-to-invite, send/delivery problems, setup pending, awaiting sign-in and no next step yet.

The first next step currently means a successful Aarla shopping handoff, rewards-email connection, or a recorded gift enquiry. It does not imply a purchase or measure every click. Completed setup and successful sign-in are authoritative server actions. Gift-enquiry telemetry retains its existing best-effort delivery, so a missing action timestamp is not proof the customer abandoned the app. Use the existing gift conversion report and GA for the later purchase/quote journey and public visits respectively. No private email address or password URL is sent to GA.

## Delivery and privacy boundaries

- Welcome jobs commit with the initial account creation/first activation, use immutable text/HTML snapshots and unique `(account, kind)` constraints, and are sent after the response or by explicit/cron recovery. Transport failure cannot undo an account setup.
- Provider network work happens outside a database transaction. Leases use `FOR UPDATE SKIP LOCKED`, bounded batches and at most eight attempts; uncertain sends keep the same key and stop before the provider's 24-hour deduplication boundary. Changed recipient emails, inactive accounts and known bounced/complained/suppressed recipients are not retried.
- Resend webhooks verify the raw body, signed Svix headers and timestamp using the installed official SDK. Oversized bodies and invalid signatures are rejected. Database failures return an error so Resend retries.
- Only the application message ID, provider ID, event timestamps and known recipients are correlated. Click URLs, IP addresses, user-agent strings, reset tokens and raw provider payloads are not stored in tracking tables or logs. Callback-before-send-response races are reconciled via the signed message tag. Duplicate/out-of-order callbacks preserve earliest known event timestamps.
- Reports run in read-only transactions. There is no automatic invitation campaign, mail batch for existing accounts, customer-data backfill, reward allocation or production migration in this release. Owner activation and provider connection are explicit.

## Validation for this release

Production build, TypeScript, focused ESLint and formatting checks pass. The unit suite passes 406 tests (62 existing environment-dependent skips). Eleven new disposable database tests cover transactional queue/replay/rollback, first activation, actual send/retry keys, recipient isolation, provider event ordering/races, coherent read-only reports, bounce suppression and sample/changed-email exclusions. Twelve existing intake integration tests pass, now also exercising a real seven-day token/password setup and the two queued welcomes on the same account. Eight production-build browser scenarios pass across the onboarding view, owner-approval UI, customer table/history, mobile/desktop layouts and anonymous access rejection. Provider calls and browser customer data are fictional fixtures; real inbox delivery, provider webhook activation and authenticated production totals remain owner-side checks.
