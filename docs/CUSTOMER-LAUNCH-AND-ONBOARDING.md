# The first 20 customers: invitations, welcome emails and tracking

## Owner steps

1. Deploy this release. New Operations account invitations last seven days, remain single-use and show the exact expiry in the email. Existing already-issued links retain their original expiry. Ordinary Forgot password links remain one hour. Expired-link errors offer **Send a new link**.
2. Open **Operations → Settings & connections → Email reporting** (direct link: `/operations/settings#email-reports`). Approve private email reporting storage if prompted, then choose **Connect email reporting**. This creates only the checksum-pinned onboarding/private connection tables that are still needed. Existing customers, passwords, gifts and points are preserved; no email campaign or backfill runs. The approval includes links to both exact SQL files. These updates stay excluded from generic customer setup.
3. GYVFT registers or repairs its delivery/bounce callback using the existing email account and saves its signing secret encrypted. If the sending key lacks management access, enter a Resend **Full access** key in the same Operations panel. No webhook URL copying, environment-variable change, deployment or tracking-domain DNS change is required. `RESEND_WEBHOOK_SECRET` remains an optional legacy fallback. **Check email connection** verifies the provider; **Refresh email status** only reads local status.
4. In **Operations → Customers**, pending-account rows show **WhatsApp Intro → Email → WhatsApp Signup**, with all actions visible. Use **Email** to send the seven-day account invitation before the signup WhatsApp. Each WhatsApp action opens an editable preview prefilled with the matched Aarla customer's primary phone, falling back to their own-name default address when that field is empty. You can edit it for this message; if no unambiguous saved number is available, enter one or leave it blank to choose a WhatsApp contact. Send manually in WhatsApp, then choose **I’ve sent it** in the preview to save a tick. Earlier messages can be marked too. A tick records Operations' confirmation, not delivery/read status; the email tick records provider acceptance. Numbers entered in the preview are not saved.
5. When a customer completes setup, the app queues two welcome emails exactly once: Aarla Rewards and GYVFT. New public signups use the same welcome queue. Opening Operations, creating an account through Ops, or applying setup SQL does not send them. Demo accounts are excluded. These emails do not allocate or promise a joining bonus, calculate rewards, mint coupons, or verify/bind a wallet.
6. Watch Operations → Analytics & conversions → Invitations & onboarding. Use **Welcome email recovery → Retry due welcome emails** for a bounded recovery batch if needed. The dedicated customer-onboarding cron also recovers due welcomes.

## Onboarding tile filters

In **Analytics & conversions → Invitations & onboarding**, each cohort tile filters the customer table and highlights the active milestone. Filtering combines with name/email search across all cohort pages; the tile totals retain their cohort-wide meaning. Click the selected tile again or Accounts in cohort to clear the milestone filter. A zero-count tile shows an empty result, and changing milestones returns to page one. Filtering sends no emails and changes no customer records.

## 1. WhatsApp: introduction

Hello [Name]! Thank you for all the love and support you’ve shown **Aarla** 💛

We’re introducing **GYVFT by Aarla**, bringing you two things:

🎁 **Aarla Rewards**
Earn points on eligible Aarla purchases and redeem them towards future orders—a little thank-you for shopping with us.

✨ **One place for all your gifting**
Keep track of important occasions, plan your celebrations and let us help with your gifting requirements—from remembering the day to finding something thoughtful.

We’re starting with 20 Aarla customers, and I’d love for you to try it. I’ll send your invitation shortly!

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

The invitation funnel counts distinct customers in the same selected cohort: invitation accepted by provider → confirmed delivery → reported open/click → completed account setup → first successful sign-in → first recorded next step. Setup/login/action counts are restricted to invited customers; direct public signups are counted separately. Open/click estimates are not evidence that a human read the email: mail privacy tools and security scanners affect both. Missing delivery/open data is unknown, not a failure. The per-customer table distinguishes ready-to-invite, send/delivery problems, setup pending, awaiting sign-in and no next step yet.

The first next step currently means a successful Aarla shopping handoff, rewards-email connection, or a recorded gift enquiry. It does not imply a purchase or measure every click. Completed setup and successful sign-in are authoritative server actions. Gift-enquiry telemetry retains its existing best-effort delivery, so a missing action timestamp is not proof the customer abandoned the app. Use the existing gift conversion report and GA for the later purchase/quote journey and public visits respectively. No private email address or password URL is sent to GA.

## Delivery and privacy boundaries

- Welcome jobs commit with the initial account creation/first activation, use immutable text/HTML snapshots and unique `(account, kind)` constraints, and are sent after the response or by explicit/cron recovery. Transport failure cannot undo an account setup.
- Provider network work happens outside a database transaction. Leases use `FOR UPDATE SKIP LOCKED`, bounded batches and at most eight attempts; uncertain sends keep the same key and stop before the provider's 24-hour deduplication boundary. Changed recipient emails, inactive accounts and known bounced/complained/suppressed recipients are not retried.
- Resend webhooks verify the raw body, signed Svix headers and timestamp using the installed official SDK. Oversized bodies and invalid signatures are rejected. Database failures return an error so Resend retries.
- Only the application message ID, provider ID, event timestamps and known recipients are correlated. Click URLs, IP addresses, user-agent strings, reset tokens and raw provider payloads are not stored in tracking tables or logs. Callback-before-send-response races are reconciled via the signed message tag. Duplicate/out-of-order callbacks preserve earliest known event timestamps.
- Reports run in read-only transactions. There is no automatic invitation campaign, mail batch for existing accounts, customer-data backfill, reward allocation or production migration in this release. Owner activation and provider connection are explicit.

## Validation for this release

Production build, TypeScript, focused ESLint and formatting checks pass. The unit suite passes 406 tests (62 existing environment-dependent skips). Eleven new disposable database tests cover transactional queue/replay/rollback, first activation, actual send/retry keys, recipient isolation, provider event ordering/races, coherent read-only reports, bounce suppression and sample/changed-email exclusions. Twelve existing intake integration tests pass, now also exercising a real seven-day token/password setup and the two queued welcomes on the same account. Eight production-build browser scenarios pass across the onboarding view, owner-approval UI, customer table/history, mobile/desktop layouts and anonymous access rejection. Provider calls and browser customer data are fictional fixtures; real inbox delivery, provider webhook activation and authenticated production totals remain owner-side checks.

## Operations outreach update

The separate WhatsApp buttons use the revised thank-you introduction with the passing 20-customer mention at the end. The signup draft uses the prepared account email; existing activated accounts receive sign-in wording. The operator can edit either draft and choose a contact or number before opening WhatsApp. Opening a draft triggers no email or server-side customer write.

New welcome and invitation emails include distinct purpose-bound HMAC signatures for first-party pixels and link redirects. Pixel tokens cannot resolve an invitation link. Click tokens resolve only the existing server-owned mail destination; reset tokens and email addresses are not embedded in tracking URLs. Old queued welcome payloads stay immutable; estimates remain approximate. Signed Resend delivery callbacks use the encrypted Operations-managed secret, with the previous environment setting accepted as a legacy fallback.

The new `20261130000002_email_report_settings.sql` adds one private settings table only, RLS-enabled and revoked from browser roles. It runs only after the operator approves storage in the connection form. Connection requests lease the row briefly, release database transactions before provider work, reuse a matching callback after uncertain creation, and only update the GYVFT callback. Existing unrelated provider connections and domain configuration are not changed. The same saved callback is repaired on reconnect; no provider connection is deleted. Management keys and signing secrets are encrypted with a purpose-specific key derived from the already-required Operations secret. No extra server encryption setting is needed. If that Operations secret changes, reconnect the email account from the panel.

Validation of the Operations outreach update: build, typecheck and focused lint pass; 415 unit checks pass (62 existing environment skips). Eight local database checks cover approved storage, encrypted credentials, reconnect/repair, stale-version rejection, provider permissions, uncertain-create recovery, stored-secret signature verification and first-party signals. The 11 onboarding and 12 intake checks also pass, including deterministic invitation retry links. Mobile/desktop browser checks cover both WhatsApp handoffs, inline connection/credential repair, the retired infrastructure instructions, customer reporting and anonymous access controls. Test provider requests and WhatsApp handoffs are intercepted; no real message or provider configuration is sent by these checks.
