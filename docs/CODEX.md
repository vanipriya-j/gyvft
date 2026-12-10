# GYVFT — Codex continuation guide

**Start here when picking up this repo in Codex.**

Repo: `vanipriya-j/gyvft` · Branch of truth: `main` · Tagline: _Your story. Our telling._

## Automatic imported-client invitations — 10 December 2026

Operations Rewards now offers a compact invitation automation panel with audience/email preview, daily limit, selected-total/all-eligible choice, progress and pause. It reuses the branded setup sender and existing mail tracking, skips prior invites/activated/blocked/business contacts, requires native SUBSCRIBED preference and rechecks native identity/preferences before sends. A private additive scoped migration adds durable per-client references and settings; deployment sends nothing. Manual and automatic sends share account/history guards, stale addresses are blocked, and uncertain retries keep the same encrypted body/provider key within 23 hours. Daily recipient reservations are serialized, provider quotas pause work, and named owner activation is audited. Two authenticated daily passes (09:50/15:50 IST) continue the queue; the two welcome emails remain post-setup only. See [workflow and retry boundaries](AUTOMATIC-CLIENT-INVITATIONS.md).

## All-client import and delivery holds — 9 December 2026

The owner requested all Aarla clients, a missing-contact list, ordinary retail points without per-order approval, separate B2B/large holds and daily maturity checks. Operations Rewards now offers one owner-started, resumable native import with a durable contact inventory, contact/hold/error filters and complete CSV exports. Valid emails preserve/reuse logins; no-email buyers retain flagged native wallets without fabricated accounts. Native current merchandise totals repair ordinary manual-order zero-line snapshots while exclusions and manual deductions remain intact. New/unearned allocations use confirmed delivery + 14 days; the owner explicitly rejected fulfillment-date fallback for historical orders. Already-issued legacy credits retain their clock. Daily authenticated cron routes check delivery holds and continue saved imports; deployment does not run the additive scoped migration, send invitations or execute a live batch. Current connected GYVFT tools lack these Operations writes. See [all-client import, timing and validation](ALL-CLIENT-REWARDS-ROLLOUT.md).

## Outreach content and call notes correction — 6 December 2026

The owner reported that the timing gates left only template headings/descriptions. Outreach now always shows complete scripts, including immediate client previews during failed/slow reads. Initial four-day timing is a notice, not a recording lock; unconfirmed email history cannot produce a sent-email claim. Feedback without a qualifying delivery shows a labelled full preview and retains the no-recent-order notice. Callers select an outcome, add up to 3,000 characters of private call notes, and explicitly save both; note-only saves work without invitation/order evidence. Notes and named attribution appear in recent history and participate in immutable retry matching, while general audit logs exclude the free text. Existing histories are retained and no new migration is required. See [calling workflow](CUSTOMER-CALL-OUTREACH.md).

## Customer outreach calling desk — 5 December 2026

Customers now offer Outreach from the row and profile: initial follow-up is due four full days after the first confirmed current-recipient invitation; order feedback requires a fully delivered native order 1–7 days old. Scripts use prior products, actual account setup and WhatsApp marks. The two existing Operations requests commands are explicitly operator-allowed; the common access wrapper passes its authenticated actor to the handler, so Kalai can read/record with her individual login. Private activity records retain outcome/template/basis and server-bound identity, with exact retry receipts and recent history. Native reads remain outside DB transactions and identity/window are rechecked before saving. No migration, real message, account provisioning or financial write accompanies deployment. See [calling workflow, eligibility and storage](CUSTOMER-CALL-OUTREACH.md).

## System-confirmed calling list — 5 December 2026

The owner requested individual invitation evidence rather than manual cohort checks. MCP `list_confirmed_outreach` requires the existing `gyvft:operations:read` scope and returns current-recipient latest-invitation provider proof, delivery timestamps and explicit WhatsApp introduction sent marks when present. Active non-demo/non-merged accounts only; adverse mail outcomes and designated business holds are excluded. Strict keyset pagination is bounded to 50 and every page is read-only. The existing authenticated Operations requests API also supports `confirmed_outreach` for named staff. No migration, message, real customer change or financial write accompanies this release; existing two-scope connections must reauthorise Operations read. See [evidence, pagination and calling-document workflow](CONFIRMED-OUTREACH.md).

## Named Operations access and activity — 3 December 2026

The owner requested two individual office logins without email. `/operations/team?users=first-operator,second-operator` prepares username-only accounts through a one-time owner-secret activation that also creates the owner's chosen personal login. The checksum-pinned private Operations-access migration is a separate scope; deployment never runs it or creates real users. Staff get private, one-use seven-day password-setup links for manual sharing; no common password or email service is required. `/operations/login` issues separate revocable 12-hour HttpOnly sessions and the existing desk opens without a shared secret. The owner manages team access and activity; staff handle daily requests/customers/rewards, with security/settings/global allocation owner-only. All Operations POST handlers now use `operationsHandler`; identity/permissions are server-enforced and new commands default owner-only. Private asset/QR reads accept staff cookies while keeping customer ownership checks. A durable audit starts before mutations and records the actor, command, IDs, safe amounts and lifecycle outcome; it is not a database before/after log. Crashes/final-update failures remain explicitly unconfirmed. Legacy recovery is labelled, not falsely assigned to an office user. No real accounts have been provisioned by Codex; final owner activation creates the prepared users. See [workflow, permissions and audit limits](OPERATIONS-TEAM-ACCESS.md).

## Scoped zero-balance reward repair — 3 December 2026

The owner requested a code fix for zero-point accounts without reviewing every row manually. Operations → Rewards now checks all active non-demo accounts whose per-wallet-clamped available balance is zero, using UUID-keyset pages. Current native customer/order reads happen outside transactions; ambiguous IDs/emails, incomplete history, inactive accounts and financial changes block the affected customer. Each zero-only preview simulates the existing order authorisation/reconciliation and rolls back; the shared fingerprint also binds the existing account and full lot balances (spent/held/expired/removed). One owner approval applies eligible repairs per customer, with exact replay receipts, independent errors/retries and no account creation, verification, coupon or invitation. Historical eligible orders can be allocated; pending holds, reviewed amounts, business/refund/evidence exclusions, manual deductions and legitimate zeros are retained/explained. The global opening allocation is not invoked. No new migration is needed and deployment does not run live corrections; the existing authenticated Operations panel runs the scoped repair. See [repair behaviour and boundaries](ZERO-REWARD-REPAIR.md).

## Next 50 outreach customers — 3 December 2026

The owner requested the next 50 after the original 20. `/setup/customer-pilot` now resolves a fixed server-only digest manifest against live Aarla customers, with no roster download/upload. Only individual buyers with valid subscribed email are selected; the first 20, organisation-review row and no-email buyers are excluded. No raw IDs/contacts enter source. Bounded read-only lookup checks completeness/identity before sequential rolled-back previews and owner-approved atomic per-customer applies. Existing account/native wallet conflicts block rather than reassign. Exact retries and fresh checks preserve existing profiles/credits. Operations Rewards links directly to the prepared batch; invitation actions remain Intro → Email → Signup, with manual WhatsApp marks. No real production import, point grant or invitation was run by Codex; owner approval uses the existing Operations secret. No migration or new environment secret is needed. See [prepared cohort workflow](CUSTOMER-REWARDS-PILOT.md).

## Unclaimed customer email duplicates — 3 December 2026

Owner requested merging a bounced-email duplicate and confirmed the email to keep. Operations customer Overview now offers a reviewed, retry-safe repair for an unused Operations-prepared duplicate. It retains the correct login, moves projects/intake/mail/contact history, keeps the single existing wallet and every financial source unchanged, revokes old links and archives the duplicate. Used accounts, additional personal/Circle/campaign activity, unknown relationships, conflicting Aarla IDs/wallets and in-flight sends block the narrow repair. Receipt/audit references reuse the existing private event stream; no migration or new secret is needed. Onboarding current-email metrics exclude old-address bounces while showing their recipient in history. Connected GYVFT tools do not expose customer account merges, and the agent has no authenticated Operations session: no real merge or customer message was run by Codex. The final owner action is inside Operations, not SQL or an upload. See [workflow and boundaries](CUSTOMER-EMAIL-MERGE.md).

## Customer campaigns — 2 December 2026

Owner requested a New Year greeting and 50 points for accounts by then, tracked as campaigns. `/operations/campaigns` has inline, pinned storage activation plus audience/email preview and explicit schedule confirmation; New Year 2027 is a prepared recipe, not automatically scheduled by deployment. The due worker freezes active non-demo accounts at the cutoff, gives one audited bonus per account, and retains unconnected entitlements for secure rewards verification/claim. Email batches freeze complete payloads and retry keys, run outside DB transactions, stop before provider idempotency expiry and reuse existing signed delivery/open/click reporting. Daily passes at 09:05/09:20 IST and Operations recovery are bounded. No production migration, enrollment, real points or customer batch was run by Codex. See [campaign operations and limits](CAMPAIGNS.md). A separate New Year morning ChatGPT check is scheduled; it must not create a duplicate campaign if access is unavailable.

## Branded customer emails — 2 December 2026

The owner approved the three centered, email-safe table layouts with small GYVFT/Aarla logos. New invitations and newly queued welcomes use the shared `customer/email-layout.ts`; the Rewards welcome derives ₹50 per point, ₹1 value, 14-day hold and 365-day expiry from the existing policy. No joining bonus is promised. Existing welcome queue bodies remain immutable. Invitation retries preserve their exact previous body through an encrypted snapshot in the existing tracking row; pre-release attempted invitations retain their previous format. No migration, customer batch or point change accompanies this release. Owner previews were sent via the Aarla Gmail mailbox; those previews do not verify Resend production delivery. The onboarding tile now says “Invitations sent”, with a provider-acceptance tooltip; counts and filtering are unchanged.

## Outreach contact formats, email recovery and onboarding filters — 2 December 2026

Own-address contact lookup now accepts a matching surname initial only with the same full first name and token count. Indian mobile numbers with a domestic leading zero normalize to +91; foreign local numbers still need an international prefix. Read-only inspection found three affected formats and the actual formatter resolved them without changing Shopify/customer records.

Setup-mail failures now retain safe provider categories and a support reference, distinguish quotas/credentials from temporary failures, and retry a transient transport error once with the exact body/key. The customer row/profile carries the latest invitation ID so a failed/in-flight retry survives refresh. Quota/permission failures do not get an automatic retry. Compact error details sit below all contact buttons. No raw provider message or customer details are echoed.

Onboarding tiles are pressed-state filter buttons with visible selection and keyboard support. Filtering and search apply to the entire cohort before the 25-row page; totals remain cohort-wide. Clicking the selected tile toggles back to all; Accounts in cohort clears the milestone selection. Changing tiles resets pagination and stale responses are aborted. Reads stay read-only; no migration or customer mail batch is involved.

## Customer contact actions and sent marks — 2 December 2026

Owner requested a setup-email action beside both WhatsApp buttons, then clarified that all actions should stay visible. Pending-account rows show Intro → Email → Signup in that suggested order. WhatsApp previews stay open after handoff and offer “I’ve sent it”, including for messages sent before tracking existed. Opening WhatsApp never marks a message. Explicit marks use the existing private customer event stream (`message.sent`, fixed `operations-whatsapp` metadata codes); primary writes are transactional and retry-safe, rather than fail-open telemetry. Customer reads report saved timestamps without writes. Ticks and hover times persist across refresh/profile navigation; email ticks mean provider acceptance, not delivery. No migration or automatic real message batch is involved.

## WhatsApp emoji handoff — 2 December 2026

An external read-only reproduction confirmed that `wa.me` rewrites emoji in the redirect to U+FFFD. Customer messages now open `https://api.whatsapp.com/send` directly, with a validated phone query when present and a once-encoded UTF-8 text query using `%20` spaces. The direct landing page's Web handoff preserved the complete fictional message. Templates, editable previews, own-address phone fallback and manual sending remain unchanged. Regression checks include emoji, joined/skin-tone sequences, Tamil, accents, newlines and URL punctuation. Existing corrupted WhatsApp drafts need reopening from a fresh Operations preview; this does not resend messages.

## WhatsApp recipient prefill — 2 December 2026

Customer Intro/Signup previews now prefill Aarla's customer phone using the existing authenticated purchase lookup, including Purchased sorting and customer details. Prefer the primary phone; when empty, an own-name default address supplies a fallback. Address names must match the Shopify customer name after case/spacing/punctuation normalization. Infer +91 only for an Indian address; foreign address fallbacks require an explicit international prefix. A late lookup fills an open untouched field; operator edits stay local to that message. Missing, invalid, conflicting or incomplete customer matches leave manual contact selection available. Other recipients' address phones are not substituted. Queries remain read-only and outside DB transactions; no new storage, account linking or automated messaging is involved.

## Public customer help and actionable order reviews — 1 December 2026

Owner requested a customer guide, then flagged an imported paid draft order showing zero eligible spend without a clear review action. Public `/help` is now the searchable customer guide, linked on website/account headers and footers; search stays local and the route is static/no-login. See [maintenance notes](CUSTOMER-HELP.md). Operations source rows now distinguish Awaiting review from a confirmed ₹0 and expose Review order. The guided dialog fetches native facts, displays merchandise/discount/GST arithmetic, accepts a retail/exclude decision and evidence reason, previews without writes and explicitly approves/allocates only that order. It uses existing rewards tables, a signed snapshot and unique receipt; it does not require a new migration or run a bulk opening batch. Other operators' stale previews fail; exact retries do not double credit. Manual adjustment setup is clearly one-time and distinct from an actual adjustment. See [review workflow](ORDER-REWARDS-REVIEW.md). Native inspection was read-only; no production point grants, manual setup or policy change ran. Current rate remains 1 per ₹50 pending the owner's explicit clarification of a ₹1,100 / 11-point example.

## Customer sorting and point provenance — 1 December 2026

Owner requested sortable customer columns, Actions instead of WhatsApp, WhatsApp icons on both buttons and explanations for zero balances. Customer/name, available points and project counts sort globally before pagination. Explicit Purchased sorting reads all matching lifetime totals in bounded 25-account batches/two workers, returns page totals without another fetch, keeps unknowns last and groups currencies; over 1,000 matches requires a narrower search. Defaults remain newest first. Customer Rewards now explains saved order/manual earnings and deductions, with paginated expandable source calculations and specific zero-balance reasons. Carry uses the full SQL window before paging; manual credits retain their Operations reason. All report/sort reads remain read-only, with no migration, sync, allocation or programme activation. The existing 14-day hold is from successful payment, not signup/import. The existing daily 09:15 IST rewards job is configured; a successful production run remains unverified. See [customer/rewards notes](OPERATIONS-CUSTOMER-REWARDS.md).

## Compact customer screens and audited point adjustments — 30 November 2026

Owner requested essential dashboard figures, inline contact actions, name-opened details and no explanatory table copy. Customers now shows compact Customer/Purchased/Points/Gifts/Open/WhatsApp columns; mobile retains name/points/both contact buttons without sideways scrolling. Name opens Overview/Rewards/Gifts with invitation, requirement and full histories. Manual Add/Remove requires a reason, rolled-back preview, signed snapshot confirmation and exact-replay protection. The checksum-pinned private `20261130000003_reward_adjustments.sql` runs only with inline owner storage approval, outside generic customer setup. Development runs no production SQL, real balance changes or messages. Immediate/365-day credits reuse lots via zero-sale excluded `gyvft://points/` sources, never Shopify orders. Removals protect held/spent/pending points; refund reconciliation reduces effective removals without false debt and restores them if earnings recover. Existing redemption rules remain. See [customer/rewards notes](OPERATIONS-CUSTOMER-REWARDS.md). The unrelated prepared-batch stash stays untouched and the 50-point welcome bonus is still not enabled.

## Operations-managed email reporting and WhatsApp buttons — 30 November 2026

Owner rejected infrastructure steps for an Operations requirement and requested two WhatsApp buttons. Customer rows now offer separate editable introduction/signup previews and optional numbers or WhatsApp contact selection; no message is automatically sent or marked read. The approved introduction thanks Aarla customers and mentions the first 20 only at the end. Settings at `/operations/settings#email-reports` connects/checks delivery reporting, reuses the existing Resend key or accepts a Full access management key in the panel, and encrypts credentials/signing secret using a distinct key derived from existing `SETUP_SECRET`. The old setup page links into this panel; no Vercel/environment/DNS step is required for this workflow. An additive pinned private settings SQL file runs only with explicit inline owner storage approval; it is excluded from generic customer setup. The connection reconciles an uncertain create, leases settings without holding a DB transaction over network calls, and edits only the canonical GYVFT callback. First-party pixels and signed redirects provide open/click estimates on new emails without changing provider-domain settings. Pixel tokens cannot resolve a setup link; click redirects only resolve server-owned message destinations. Old queued bodies stay immutable. `RESEND_WEBHOOK_SECRET` is a legacy fallback. No production SQL, real message or provider configuration was run by Codex; the owner operates the new controls.

## Seven-day invitations, welcome emails and onboarding funnel — 30 November 2026

See [CUSTOMER-LAUNCH-AND-ONBOARDING.md](CUSTOMER-LAUNCH-AND-ONBOARDING.md) for four customer messages and owner activation. New setup invitations last seven days; ordinary password recovery remains one hour. The owner requested two automatic welcomes after setup plus email/drop-off tracking. The additive, checksum-pinned `20261130000001_customer_onboarding.sql` creates two private tables only and is excluded from generic customer setup. Owner approval at `/setup/onboarding` is required; no production SQL, points allocation, customer invitations or data backfill has run. Registration/first prepared-account activation queues two immutable, uniquely keyed emails; provider work runs after the response or bounded recovery. Operations Analytics shows per-customer invitation delivery/open/click and actual setup/sign-in/first action. Resend's signed webhook at `/api/webhooks/resend` now uses the Operations-managed connection described above; opens/clicks remain approximate. Public GA receives no private tracking payloads. The 50-point bonus is still not enabled. WhatsApp messages are reviewed through the per-customer buttons and sent manually in WhatsApp.

## Operations customer table and rewards visibility — 30 November 2026

See [OPERATIONS-CUSTOMER-REWARDS.md](OPERATIONS-CUSTOMER-REWARDS.md). `/operations/customers` replaces customer cards with paged search, separate Aarla lifetime purchases and GYVFT verified payments, recorded rewards, gift/open-request counts and existing account actions. `/operations/rewards` gains per-customer balances, independently paged ledger and complete coupon/redemption history. A single matching wallet opens directly from Customers; email matches do not bind or verify it. Reports are database-enforced read-only, flag recalculation due and never call reconciliation or change customer points. Purchase totals use read-only Shopify lookups after releasing the DB transaction; unknown totals stay unconfirmed, and sample accounts skip Shopify. No migration, financial allocation, invitation or welcome-email batch is run. Existing email uniqueness and secure setup/reset claim flow are unchanged.

## Rewards across products — 30 November 2026

The owner explicitly removed the collection restriction: earning and new reward coupons apply across Aarla products. Customer-pilot checks and order scans work with a null collection setting; Operations no longer asks for a collection. New coupon intents use `all` in the existing scope column and Shopify `items: { all: true }`; the validator still checks the original collection on already-issued legacy coupons. No schema migration or automatic programme activation is needed. Scheduled order scans stay paused while the programme is off, so deployment does not start a real-customer history import. Existing reservation reconciliation continues. The 50-point joining bonus is a proposal only, not credited or enabled. The owner chose the manual customer JSON flow for this round; a separate prepared-batch convenience change remains unfinished and is not part of this release.

## Owner-run customer and rewards test — 28 November 2026

See [CUSTOMER-REWARDS-PILOT.md](CUSTOMER-REWARDS-PILOT.md). The owner requested creating the first outreach customers and importing rewards from their Shopify orders using the existing secret-entered Operations workflow. `/setup/customer-pilot` accepts a local JSON roster (up to 20), checks each customer in a rolled-back database transaction, then applies a reviewed, version-bound account/order allocation per customer. It preserves existing account passwords, profiles, wallet verification, credited order facts and unrelated customers; exact replay and rechecking avoid duplicate points. New wallets still require customer email verification. No new migration, production SQL execution, programme activation, welcome bonus, invitation or Shopify mutation accompanies this change. Production use requires deployment, existing intake/rewards tables and the owner's authenticated check/apply. Do not ask the owner to share their production secret with Codex for this workflow.

## Supavisor driver compatibility — 26 November 2026

Live checks after transaction-pool activation exposed Postgres.js 3.4.9's upstream Supavisor pipelining hang: isolated API reads succeeded while overlapping SSR reads never settled. The follow-up pins 4.1.1, uses `max_pipeline: 1`, keeps legacy parameter inference, and adds driver queue/query/cancel deadlines. No production schema/data changes accompany it. See [capacity/driver notes](DATABASE-CAPACITY-AND-SAVES.md#driver-compatibility-and-deadlines) and the guarded driver integration tests. Do not undo non-pipelined operation or set the v3 `max_pipeline: 0` workaround. Existing monetary side effects keep their reconciliation/idempotency boundaries.

## Resilient saves and complete demos — 26 November 2026

See [DATABASE-CAPACITY-AND-SAVES.md](DATABASE-CAPACITY-AND-SAVES.md). Private page prefetch is disabled, Circles readiness is render-cached, telemetry moves after the response, and the customer JSON API has bounded admission/backpressure. Profile/person/occasion submissions use an account-scoped tab outbox, coalesced retries and transaction-protected conflict/replay checks; never reuse that queue for approvals, money or provider actions. Four demo accounts gain local sample rewards/checkout/catalogue and owned attachment/gallery/delivery read models without live rewards activation, production SQL or real provider work. Existing credentials and customer rows are preserved. Local validation is recorded in the document; production traffic capacity remains unverified.

## Serverless database connection incident — 26 November 2026

Live demo navigation and sign-in intermittently failed with Supabase `EMAXCONNSESSION` (`XX000`), the session pool’s 15-client ceiling. On Vercel, the shared database client now converts only managed Supabase session-pooler endpoints on port 5432 to the same host/project/credentials on transaction port 6543. Each process reuses one connection, releases idle connections after five seconds and keeps prepared statements off. Non-Supabase, explicit custom-port and development endpoints remain as configured. No schema/data/credential change or production migration accompanies this repair. See `src/lib/database/pooling.ts` and its endpoint-preservation tests.

## D2C rewards — 25 November 2026

See [D2C-REWARDS.md](D2C-REWARDS.md). GYVFT owns calculation, wallet, verified-email binding, historical preview/approval and native coupon issuance; Aarla handles checkout. Version one earns 2%, holds 14 days, expires after 365 days and caps redemption at 25% of eligible merchandise. No stacking and no earning on redemption orders. Own birthday/anniversary offers are annual ₹150/₹1,500 coupons. Daily updated-order pull is bounded/resumable; uncertain provider results retain the same reservation/code. Customer and Operations Rewards screens share domain services. The additive checksum-pinned rewards SQL is deliberately excluded from generic customer setup and requires owner activation at `/setup/rewards`; opening points need separate explicit snapshot approval. No production migration, points, price changes, emails or native coupons accompanied development. Redemption refunds still require manual review; do not claim automatic points restoration.

## Agent Operations expansion — 24 November 2026

See [AGENT-OPERATIONS.md](AGENT-OPERATIONS.md). The owner authorised publication, customer messaging, offline customer approval with attached proof, payment requests/receipt recording and Shopify handoff through MCP. Fifteen tools now use granular OAuth scopes; existing read/draft grants never gain new privileges automatically. Offline decisions share the customer approval service and save proof atomically; evidence is Operations-only. Payment requests carry exact snapshots, suppress stale asks and link to locally generated amount-prefilled UPI QR. Existing Shopify B2C/single-line gates remain; agent creation never implicitly syncs an additional payment. Additive SQL03/04 require separate owner approval at `/setup/agent-operations`; no production SQL, real email or Shopify write was performed. Refresh/reconnect the ChatGPT app after activation. Tests and local production-build browser results are documented; direct dispatch to a user’s Dot is not provided by this MCP.

## Operations customer intake — 24 November 2026

See [OPERATIONS-CUSTOMER-INTAKE.md](OPERATIONS-CUSTOMER-INTAKE.md). Operations can create a customer or explicitly select an existing account, record a requirement with PDFs/images, and send a separate secure password-setup email. Existing passwords/profiles are preserved. Intake saves are atomic and retry-safe; files are private to the owning customer and Ops. A single additive, checksum-pinned SQL file (`20261124000003_operations_intake.sql`) awaits owner review through `/setup/operations-intake`; no production SQL or email was run. Do not use generic setup to apply unrelated pending files. The existing MCP request read now includes the submitted structured brief and attachment metadata, without OCR or file disclosure. Production-build browser, local PostgreSQL and 370 automated checks passed. The owner has additionally requested expanding MCP Operations actions, including customer offline approval with attached proof and payment requests; that expansion is a separate follow-on to this release.

## Proposal galleries and GPT drafts — 24 November 2026

See [PROPOSAL-WORKSPACE-AND-MCP.md](PROPOSAL-WORKSPACE-AND-MCP.md). The owner requested six-image options, drag/drop and clipboard paste, reviewed JSON/text filling and an MCP connection. Operations and GPT use the same private option draft model and version guards; only the owner publishes and queues the customer notification. Customer galleries preserve owned/hidden/private boundaries. The two new additive SQL files require explicit owner approval and have dedicated checksum-pinned activation pages (`/setup/option-images` or `/setup/agent-proposals`); no production SQL has been run. GPT access defaults off and is enabled/revoked in Operations settings after activation. The canonical MCP URL is `https://www.gyvft.com/mcp`, using OAuth/PKCE and OpenAI file parameters, not a public operator secret or a paid AI backend. Retain the gallery's legacy cover fallback before activation, do not expose private options through customer counts/task flags, and never restore customer selection of unpublished options. Actual ChatGPT connection and host-provided file upload remain owner-side live checks.

## Traffic and conversion analytics — 24 November 2026

See [CONVERSION-ANALYTICS.md](CONVERSION-ANALYTICS.md). The owner supplied public GA4 stream `G-XFWQJZM0RN` and confirmed Enhanced measurement is switched off. The shared public configuration uses that stream unless explicitly overridden (an empty env override disables it). Consent gates manual SPA page views and success-only signup/brief/quote-request events; private values and Operations/Studio/setup routes are excluded. Operations adds a read-only Analytics & conversions view over existing request records, defaulting to the owner's **3 days** for stalled follow-ups, with clear denominators and safe CSV export. GA traffic figures remain in Google Analytics; no reporting API connection is claimed. Build, 324 unit tests, an isolated PostgreSQL report test and 320/390/1440px browser checks passed. Google transport was intercepted during local QA, so those checks do not establish live ingestion. No migration, backfill, data deletion, customer message or Shopify write accompanies this release.

## Orient and BITS case-study update — 24 November 2026

The owner requested retaining the existing Stories collection, adding Orient Star’s Diwali curation at the top, then restaging finished BITS yearbook photographs in GYVFT’s visual language and publishing the result. See [Orient provenance](gyvft/orient-star.md) and [BITS provenance](gyvft/bits-2001.md). Orient is featured once above the category sections; the earlier story order is retained. BITS replaces its interim visual with two clearly labelled styled product mockups, updates its narrative around the 25-year reunion and adds an illustrated-spread gallery. The other 15 existing story records and all redirects are unchanged. Gallery images preserve their aspect ratios and the Orient card has a readable transcript. A confirmed reduced-motion hydration issue in `MotionReveal` is fixed without changing ordinary animations or layouts. No migration, data deletion or Shopify operation accompanies this content release.

## Account-first customer website launch — 23 November 2026

24 November update: the owner supplied the new 59-second solution film. Its web copy, frame poster, Drive fallback link and visible-text alternative replace the earlier 86-second version. The original problem film is preserved. The new MP4 has no embedded captions; the timed track is explicitly labelled as descriptions of on-screen text, with a readable alternative, rather than retaining the old narration captions. See the film provenance in [CUSTOMER-WEBSITE.md](CUSTOMER-WEBSITE.md).

See [CUSTOMER-WEBSITE.md](CUSTOMER-WEBSITE.md). The owner approved production integration; PR #65 deployed successfully and live HTTP checks confirmed the new homepage, section links, registration/sign-in/recovery entries, hero image and film files. The site explains people/occasions/gifts/Circles, opens registration directly via `/account/login?mode=signup`, retains Aarla portfolio proof and separates the ongoing 5% store benefit from custom quotes. Each code is single-use and expires after 24 hours; the benefit remains available on subsequent shopping visits. Public navigation, privacy choices and the post-enquiry account invitation support signup. Media is click-to-play and static, with no new runtime filesystem reads. The owner’s revised 59-second solution film is integrated as described above. No migration or customer-data operation is involved. HTTP/build/unit checks do not establish desktop/mobile browser or submitted-signup verification; consult the review document for that limit.

## Confirmed coupon-create defect — 23 November 2026

A direct live reproduction of the coupon payload returned `INVALID` for both `customerGets.appliesOnSubscription` and `customerGets.appliesOnOneTimePurchase`: Shopify forbids supplying either field when Aarla does not use subscriptions, including a false value. Removing both inputs succeeded in the same store: ACTIVE, 5%, one specified customer, usage limit one, exactly 24-hour expiry, minimum requirement null, and returned ordinary-purchase/subscription defaults true/false. The app now omits the unsupported inputs but still validates those returned defaults. Unit and browser fixtures enforce the real merchant restriction rather than echoing the invalid input flags. One controlled diagnostic coupon was created through the connector to establish this evidence, tagged outside the app's `gyvft` namespace; no order/payment, production SQL or deletion occurred. Application handoff/reuse still requires a real authenticated retry after release.

## Pinned Aarla Shopify domain — 23 November 2026

The owner's live Operations result identified the configured store-domain value as invalid. The Shopify connector verified `aarla-merch.myshopify.com`; the owner explicitly requested hardcoding it. `shopifyStoreDomain()` now returns that fixed host for token exchange, Admin requests and coupon identity. `SHOPIFY_SHOP_DOMAIN` is retired and ignored, including stale values already in Vercel. Only the server credentials remain configurable. Fixture transports intercept the pinned host and continue blocking live writes. No credential, schema or data change is made. A subsequent live check must still establish authentication, permissions and the coupon handoff; removing the confirmed domain blocker alone is not full sign-off.

## Live Aarla handoff investigation — 23 November 2026

The owner hit a generic handoff error. A read-only store audit found one exact existing customer and no GYVFT coupons; that does not identify the deployed credential's failure or verify a live handoff. Matching now uses current `defaultEmailAddress.emailAddress` instead of deprecated `Customer.email`; creation reads only the new ID. Operations' read-only connection check also probes protected email access and requires customer-write capability, rather than checking discounts alone. Failures carry a support reference correlated with a safe runtime log (phase, operation, classified code/status/provider enum). Raw provider messages, input values, credentials and coupon strings are not logged. The event allowlist retains this route/operation. Same-code reconciliation still runs before surfacing coupon-create rejection; no retries create another generation. No production DB access/log access, migration, credential rotation, coupon or order write was performed by the agent. The owner's live Operations result/retry remains required; do not call the incident resolved from simulated tests.

## Aarla OS client credentials — 21 November 2026

GYVFT reuses the owner's installed Aarla OS Shopify app through server-only `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` (with the store now pinned as described above). See [AARLA-SHOPPING-SAVING.md](AARLA-SHOPPING-SAVING.md). The app/store must share a Shopify organization. Runtime authentication caches tokens by credential/store hash, coalesces concurrent exchange and renews from the returned expiry. Legacy static tokens remain supported when no client pair is set. Never request secrets in chat, put them in public env vars, rotate/uninstall the shared app or replay financial mutations automatically. Builds never authenticate/migrate; no schema change accompanies this support.

## Personal Aarla shopping saving — 21 November 2026

Read [AARLA-SHOPPING-SAVING.md](AARLA-SHOPPING-SAVING.md). Signed-in retail links open a private handoff, reuse a live 5% coupon or create a 24-hour single-redemption code restricted to the linked Shopify customer, then use Shopify's discount redirect URL. Shopify stores coupon state; no migration is added. Canonical customer-specific codes protect concurrent/uncertain creation. Operations has a read-only deployed-credential scope check. Demo users never mint real coupons. The API rejects arbitrary redirects/identities and fails closed on changed native eligibility. Actual merchant checkout remains a live verification step; local fixture results do not establish redemption/inbox/order behaviour in production.

## Shipping-only setup and live verification — 20 November 2026

The user approved the exact shipping SQL, with no deletions or existing-record changes. `/setup/shipping` uses the existing operator secret to read status first, then run only that checksum-verified file. The server blocks if an earlier customer migration is missing. Generic `/setup` still applies all pending customer migrations; direct the owner to the shipping-only page for this approval. No build/startup migrations were added. Production database access remains unconnected in this workspace; do not claim the SQL has run without live evidence. See [PRODUCTION-VERIFICATION.md](PRODUCTION-VERIFICATION.md) for the owner/developer acceptance gates and unresolved original-account lookup.

## Parcel shipping — 20 November 2026

See [SHIPPING.md](SHIPPING.md). Operations has encrypted Delhivery staging/live key settings, per-parcel manifests and batch pickup requests, safe reference reconciliation, tracking refresh/recovery and manual Porter/other-courier/store collection. Customer Delivery reads the same owned parcel records. Whole-order progress cannot bypass a partial allocation. Shopify's single batch line is not auto-fulfilled. Production activation requires separately approved additive SQL `20261120000001_shipping.sql`; opening pages/builds never applies it. No live carrier booking or production data write occurred during development. B2B entities/GST/bill-to implementation remains outside this shipping release.

## Function bundle storage — 20 November 2026

Public image existence/dimensions use `public-assets.generated.json`, generated by the metadata-only build/dev step. Do not reintroduce a dynamic runtime filesystem walk/check under `public`; it made Next trace the image tree into route dependencies. The demo seed must keep its two exact literal file reads and explicit tracing includes. See [DEPLOYMENT-STORAGE.md](DEPLOYMENT-STORAGE.md) for measured local reductions and the distinction from Vercel's all-projects/retained-deployment meter. No deployment history or images were deleted. Metadata generation is not a migration hook.

## B2B entity, billing and delivery decisions — 20 November 2026

Read [BUSINESS-ENTITIES-AND-DELIVERY.md](BUSINESS-ENTITIES-AND-DELIVERY.md) before expanding B2B. An individual can buy personally or for an explicitly authorised legal entity; circles are community/access-to-occasions context, not bill-to records or purchasing authority. The plan covers legal/trading names, several GST registrations, registered/office/billing addresses, versioned billing snapshots and one/multiple/individual delivery allocations. `/business-review.html` is an interactive fictional-data review, **not a working B2B application**. The existing Shopify adapter is B2C-only, with one address and one custom batch line; the new handoff must not simply remove its guard or imply multi-address fulfilment works. Production entity persistence/APIs and GST invoicing remain implementation work after UX review and separate approval of any exact production SQL. No migration, backfill or deletion accompanies this plan.

## Customer email recovery — 19 November 2026

Email-first notifications reuse the existing outbox with no migration. Immediate attempts have bounded transient retry; a dedicated customer cron and Operations controls recover due batches independently of legacy Studio tables. Operations shows configuration, attempts and queue counts; provider acceptance is not labelled inbox delivery. Demo identities and sample requests never send. WhatsApp is deferred at the user's request. See [CUSTOMER-NOTIFICATIONS.md](CUSTOMER-NOTIFICATIONS.md) for coverage, deployment checks and daily recovery limits, and [CUSTOMER-PILOT-REVIEW.md](CUSTOMER-PILOT-REVIEW.md) for the copyable review brief. No production migration or data deletion is part of this release.

## Completing disconnected sample data — 19 November 2026

`/operations/demo-data/circles` completes existing demo memberships without customer passwords. The explicit operator command also corrects untouched v1 occasion relationships/recipient links using the canonical fixture context map. No migration or deletion is involved. Existing memberships, consent and account passwords are preserved; production data changes still require the operator to submit the command. See [CIRCLES.md](CIRCLES.md).

## Real Circles implementation — 19 November 2026

See [CIRCLES.md](CIRCLES.md). Real circle records, navigation, creation, accepted memberships, invitations, admin-only recipients, shared occasions, per-circle profile consent, owner/admin controls and institutional verification are implemented on the Circles release branch. Production activation is held for explicit approval of additive migration `20261119000002_circles.sql`. No production migration or deletion was performed. Builds/startup never migrate. The explicit demo action adds five circles without resetting existing passwords or membership choices.

## Explicit customer demo workspaces — 19 November 2026

`/operations/demo-data` is an explicit data-only operator command for four fictional accounts with rich history. It uses the approved schema, preserves existing passwords and records, links only known fictional gifts to their new circles, and does not run migrations or external writes. See the four-workspace section in [CUSTOMER-PORTAL.md](CUSTOMER-PORTAL.md). Before the Circles release, organisation/community labels were context only; the new explicit seed adds real memberships after its separately approved schema update. Demo customer money is labelled and scoped to those four identities; live Operations totals exclude it.

## Customer authentication verification — 19 November 2026

See [CUSTOMER-AUTH-VERIFICATION.md](CUSTOMER-AUTH-VERIFICATION.md) for actual browser/database coverage and unresolved live recovery. Reset throttling now shows the retry wait; classified auth diagnostics record operation and failure stage without input or raw errors. Local/captured-mail success does not establish production signup or reset delivery. Do not describe the application as fully browser-verified.

## Shared theme, navigation and Operations dashboard — 19 November 2026

The public site and applications now use one approved root palette; Customer Home no longer keeps its own brown actions. Account navigation has pending feedback/loading states, Home defers external catalogue reads, and request aggregates load related data concurrently after ownership checks. `/operations` starts with the live dashboard, while `/operations/requests` remains the queue. See [OPERATIONS-DASHBOARD.md](OPERATIONS-DASHBOARD.md) for definitions, exclusions and next design work. Rich analytics/report exports, customer administration and named team roles remain separate follow-up work. Circles is covered by the proposed release above.

## Approved individual gifting application — 19 November 2026

The Revision 4 customer and Operations flow is now implemented in the application. Start at [APPROVED-GIFTING-RELEASE.md](APPROVED-GIFTING-RELEASE.md) for routes, the shared object model, release migration, permissions, Shopify boundaries and verification. `/design-review.html` remains a fictional-data reference, separate from `/account` and `/operations`.

The release adds private brief drafts/history, people/invitations/profiles, linked recurring occasions, version-specific changes, private operator approval drafts/notes/tasks, and independently revocable feedback/photo publication. Customer quote approval unlocks the 50% advance; the balance is due before dispatch. Production and official-order locks are enforced on the server. Named dialogs and 44px mobile targets carry into the real screens.

Apply the explicit customer manifest manually through the secret-protected `/setup` workflow. Builds and deployments do not run migrations. The automatic production-build hook from PR #45 was removed on 19 November 2026; do not reintroduce migration execution into build, deployment or startup hooks. The user requires explicit approval before each production migration or data-deletion operation. Approval to build/deploy or add demo records does not authorize either action. Removing the hook does not roll back applied SQL or restore missing records. Application authentication remains DB-owned, and Shopify requires its own deployment credential. AI curation remains future work; the proposed Circles release is described above.

## Working customer and Operations gifting flow — 17 November 2026

The individual gift workspace is implemented: compact Overview, Options, Quote & payment, Activity and Messages, with separate occasion/delivery details. Operations groups the same request into brief/next steps, options, quote/design, payments, fulfilment, messages and activity. `request.ts` reads the owned request aggregate; `request-workflow.ts` resolves its domain state for both roles. Existing commands retain authoritative ownership, immutable selections/approval versions and payment/fulfilment checks. No screen-specific endpoint or migration was added. See [CUSTOMER-PORTAL.md](CUSTOMER-PORTAL.md#working-gift-workspace-and-operations) for usage, testing and Shopify limitations. AI curation remains future work.

## Approved customer Home backend — 17 November 2026

The desktop/mobile Home designs share a new authenticated section API and data service. See [`CUSTOMER-HOME-ARCHITECTURE.md`](CUSTOMER-HOME-ARCHITECTURE.md) for contracts, ownership, carousel pagination, financial-year semantics and rollout. Apply `20261117000001_customer_home.sql` through customer setup for saved Aarla products. The approved desktop/mobile Home is connected to these services, using tighter [application typography and spacing](APPLICATION-UI-STANDARDS.md). Request history and occasion management remain reachable; saved ideas and verified-payment history have dedicated views. The individual gift detail workspace is now implemented; see the working-flow note above.

## Gift options and workspace — 16 November 2026

The reviewed customer flow now includes a two-column curated options page, separate saved customer workspaces, optional indicative pricing, Show/Hide controls and immutable quote selections. Operations publishes manual hamper visuals/contents and links quotes to the latest selected snapshot. Start at [`GIFT-WORKSPACE.md`](GIFT-WORKSPACE.md) for rollout, customer/admin usage and local verification. Apply `20261116000001_gift_workspace.sql` through the customer-only `/setup` manifest before using the new screens.

## Customer portal update — 14 November 2026

The current customer release uses **GYVFT-owned email/password accounts and database sessions**, independent of the legacy Studio Supabase Auth code described below. Start with [`CUSTOMER-PORTAL.md`](CUSTOMER-PORTAL.md), [`USER-MANUAL.md`](USER-MANUAL.md) and [`PRODUCT-BACKLOG.md`](PRODUCT-BACKLOG.md). `/setup` installs only the explicit customer migration manifest; `/operations` provides app reports using the existing operator secret. Infrastructure monitoring remains on Vercel; no OpenTelemetry/Grafana service is required. Production still needs the new migrations applied before accounts can be created.

| Doc                                             | Use for                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| **This file (`docs/CODEX.md`)**                 | Current state, what to build next, gotchas                            |
| [`README.md`](../README.md)                     | Full setup: Studio, DB, Auth, integrations, deploy, env table         |
| [`docs/gyvft/IMPLEMENT.md`](gyvft/IMPLEMENT.md) | Public imagery / case-study rules                                     |
| [`docs/gyvft/review.md`](gyvft/review.md)       | Editorial backlog for stories                                         |
| [`AGENTS.md`](../AGENTS.md)                     | Next.js caveat (custom version — read `node_modules/next/dist/docs/`) |

---

## 1. What the product is

Two surfaces in one Next.js App Router app:

1. **Public marketing + lead capture** (`src/app/(public)`) — brand site, storytelling portfolio, forms.
2. **GYVFT Studio** (`src/app/studio`) — authenticated CRM / ops (opportunities, contacts, orgs, campaigns, landing pages, tasks, integrations, consent, security).

Public site can send lead emails **without** a database. Studio needs Postgres + Supabase Auth/Storage.

---

## 2. Stack (quick)

- **Next.js** (custom/breaking — do not assume stock Next APIs; check local docs)
- **React**, **Tailwind**, **Framer Motion**, **Zod**, **react-hook-form**
- **Postgres** via `postgres` + repositories
- **Supabase** Auth + Storage (publishable/secret keys preferred over legacy JWT)
- **Resend** (public + Studio email)
- **OpenAI** (opportunity summaries, fail-open)
- **Meta CAPI / Pixel**, GTM, GA4, Clarity (consent-gated)
- **Vitest** unit tests · **Playwright** e2e · Vercel crons for email/webhook retries

---

## 3. Current `main` status (as of docs refresh)

### Done and merged

- Public site pages: home, why-gyvft, stories (portfolio), orgs, forms, legal.
- Storytelling content in `src/content/stories.ts` (16 case studies after Kumon merge).
- GYVFT image system under `public/images/gyvft/` + docs in `docs/gyvft/`.
- Homepage hero → `/images/gyvft/homepage/01-home-hero_01.png` (no legacy fallback; no logo in hero).
- Brand logo → `/images/brand/GYVFT_3x.png` (header/footer only).
- Form emails → `aarla@aarla.in` with Resend unverified-domain fallback to `onboarding@resend.dev`.
- After email: fail-open forward to **Aarla OS** story leads (`STORY_LEADS_API_KEY`; URL hardcoded).
- Kumon consolidated to **Kumon Gifting** at `/stories/kumon-delegate-gifting`; `/stories/kumon-winner-gifts` redirects there.
- Photo Gauge, Veeramakaliamman, Diwali heroes wired to uploaded assets (Diwali file lives at `diwali-gifting/hero.png` while slug stays `private-diwali-hampers`).
- Studio CRM foundation, RLS migrations, integrations, consent banner, crons.

### Permanent story redirects (`next.config.ts`)

| From                                  | To                                   |
| ------------------------------------- | ------------------------------------ |
| `/stories/dancer-gift-sets`           | `/stories/various-dance-schools`     |
| `/stories/sishyakulam`                | `/stories/various-music-schools`     |
| `/stories/barclays-team-award-badges` | `/stories/natwest-team-event-badges` |
| `/stories/kumon-winner-gifts`         | `/stories/kumon-delegate-gifting`    |

### Open product / editorial work

See `docs/gyvft/review.md`. Highest signal:

- Various Dance Schools / Various Music Schools still `review`
- BITS 2001 still `review`
- Several “ready” stories still have provisional copy
- Studio: deepen polish, retention jobs, real malware scan, richer analytics→GTM bridging (gaps noted in README)

No open PRs required for the imagery/Kumon work — that is on `main`.

---

## 4. Public site map

| Route                                          | Notes                                             |
| ---------------------------------------------- | ------------------------------------------------- |
| `/`                                            | Hero + sections via `publicMedia` / `PublicImage` |
| `/why-gyvft`                                   | Brand story                                       |
| `/stories`                                     | Grouped portfolio listing                         |
| `/stories/[slug]`                              | Case study detail + related stories               |
| `/for-organisations`                           | Org page + hero from gyvft homepage assets        |
| `/tell-your-story`                             | Lead form                                         |
| `/become-a-merch-partner`                      | Partner form                                      |
| `/book-a-discovery`                            | Discovery form                                    |
| `/upload-a-brief`                              | Brief + file upload                               |
| `/l/[slug]`                                    | Published campaign landing pages                  |
| `/thank-you`, `/privacy`, `/cookies`, `/terms` | Utility / legal                                   |

**Content source of truth for stories:** `src/content/stories.ts`  
**Homepage image registry:** `src/config/public-media.ts`  
**Asset inventory:** `docs/gyvft/homepage.json`, `docs/gyvft/case-studies.json`

### Imagery rules (do not violate)

1. Prefer `public/images/gyvft/...`. Do **not** move assets into `aarla-source` or `brand`.
2. Do **not** move/rename/regenerate uploaded PNGs unless the user asks. If folder ≠ slug (e.g. Diwali), point the story hero at the existing path (`heroAsset()`).
3. Statuses: `ready` | `review` | `reference-required`. In production, `reference-required` forces a placeholder in `StoryMedia` even if a file exists.
4. Homepage **hero** must not use `fallbackSrc`. Other homepage sections may still fall back to `aarla-source/optimized` until their gyvft files exist.
5. Never put a second GYVFT logo inside the hero; nav/footer only.

Accuracy rules from IMPLEMENT (still in force): dance totes framing; music school product mappings; Thambi = posthumous 100th year; NatWest not Barclays; keep cardiologist commissions distinct; Kumon product list constraints.

---

## 5. Lead capture path (public)

```
Form (Zod) → src/actions/public-forms.ts
  → src/services/leads/submit-public-lead.ts
      → email via src/services/email/public-resend.ts  (inbox defaults aarla@aarla.in)
      → Aarla OS via src/services/leads/aarla-story-leads.ts  (fail-open)
```

If Studio DB is configured, full CRM opportunity capture also runs through `src/services/opportunities/lead-capture.ts` (AI, Meta, webhooks, storage — all fail-open secondary effects).

Health: `GET /api/health` reports public Resend config status.

---

## 6. Studio map (summary)

Auth: Supabase (`/studio/login`, forgot/reset). No public signup. Middleware protects `/studio/*`.

Roles: `owner` | `admin` | `contributor` (RLS + app checks).

Areas: dashboard, opportunities, contacts, organisations, tasks, analytics, campaigns, landing pages, forms, integrations + logs, settings (workspace, users, security, consent).

Deeper setup: **README.md** sections 4–25.

---

## 7. Environment (public vs Studio)

Copy `.env.example` → `.env.local`.

**Public site minimum:** `RESEND_API_KEY` (+ optional from/leads overrides). Defaults: from/inbox `aarla@aarla.in`.

**Aarla OS CRM forward:** `STORY_LEADS_API_KEY` (aliases `GYVFT_LEADS_API_KEY` / deprecated `AARLA_STORY_LEADS_API_KEY`). Intake URL is hardcoded in `aarla-story-leads.ts`.

**Studio / production:** `DATABASE_URL`, Supabase URL + publishable + secret keys, `INTEGRATION_ENCRYPTION_KEY`, `NEXT_PUBLIC_APP_URL`, optional OpenAI/Meta/GTM/GA4/Clarity, `CRON_SECRET`.

Full table: README §21.

---

## 8. Commands

```bash
npm install
cp .env.example .env.local
npm run dev                 # http://localhost:3000
npm run lint
npm run typecheck
npm test                    # vitest unit
npm run test:e2e            # playwright
npm run build               # prefer NODE_ENV=production npm run build
npm run db:migrate          # needs DATABASE_URL
npm run create-owner -- --email=owner@example.com
npm run seed:dev / reset:dev  # local only; production-guarded
```

---

## 9. Suggested next work for Codex

Priority order unless the user redirects:

1. **Editorial / content** — clear `review` stories (dance, music, BITS); tighten provisional copy on new ready pages (`docs/gyvft/review.md`).
2. **Homepage completeness** — confirm every `homepage.json` asset is on disk and drop unnecessary `fallbackSrc` entries once files exist.
3. **Public QA** — desktop/mobile crops on home + all story heroes; redirects; forms still email + Aarla forward.
4. **Studio hardening** — retention/purge jobs, real brief malware scan, consent_records persistence, GTM `dataLayer` bridging (README gaps).
5. **Tests** — extend unit coverage for new lead/email paths; keep e2e forms green.

When adding images: place under the existing folder names; wire paths in `stories.ts` / `public-media.ts`; update `docs/gyvft/*.json` + `review.md`.

Branch naming if using Cursor-style agents: `cursor/<descriptive-name>-3f8c`.

---

## 10. File map

```text
README.md                          Full platform setup & ops
docs/CODEX.md                      ← You are here (continuation)
docs/CURSOR-HANDOFF.md             Historical Cursor session notes (superseded by this file for “what next”)
docs/gyvft/IMPLEMENT.md            Imagery implementation brief
docs/gyvft/homepage.json           Homepage asset names
docs/gyvft/case-studies.json       Case-study inventory
docs/gyvft/review.md               Editorial matrix
AGENTS.md / CLAUDE.md              Next.js agent rules

src/app/(public)/                  Public pages
src/app/studio/                    Studio pages
src/app/api/                       Health, events, consent, uploads, crons
src/actions/                       Server actions (public forms + studio)
src/content/stories.ts             Story portfolio
src/config/public-media.ts         Homepage media registry
src/config/env.ts                  Zod env schema
src/services/email/public-resend.ts
src/services/leads/*               Public lead email + Aarla forward
src/services/opportunities/*       Full CRM lead capture
src/components/public/*            Hero, StoryMedia, PublicImage, brand, sections
public/images/gyvft/               Public marketing assets
public/images/brand/               Logo masters
public/images/aarla-source/        Legacy fallbacks only
supabase/migrations/               Schema + RLS + storage
tests/unit|e2e|integration         Automated tests
```

---

## 11. Do / don’t for agents

**Do**

- Read Next local docs before framework changes.
- Fail-open on secondary integrations (email CRM forward, AI, Meta, webhooks).
- Keep story slug stable when only the asset folder differs.
- Preserve human PR description edits if updating PRs.

**Don’t**

- Deploy unless asked.
- Invent Barclays claims; merge the two cardiologist doctors; reassign music-school products.
- Layer new hero images over old ones or reintroduce hero-embedded logos.
- Use `gh` for write operations if Cursor ManagePullRequest is the project’s PR tool (when in Cursor Cloud).
