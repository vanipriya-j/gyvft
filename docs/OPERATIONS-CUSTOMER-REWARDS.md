# Operations customer table and rewards history

The customer directory at `/operations/customers` is a searchable, paged table. It is also reachable from the existing Operations Customers navigation. The operator enters the same Operations secret; customer sign-in is separate.

## What the table shows

- **Customer:** name/email; click the name for Overview, Rewards and Gifts.
- **Purchased:** Aarla lifetime spend and order count, normally checked only for visible customers. Existing links/exact email matches are read without binding or updating customers. Failed/partial lookups stay Not confirmed; sample accounts skip Shopify.
- **Points:** recorded available points; pending/reserved context is in the tooltip and customer screen.
- **Gifts / Open:** confirmed gift count and open enquiries/projects. Drafts are excluded.
- **Actions:** inline Intro and Signup buttons with WhatsApp icons open editable previews. Sending remains a manual WhatsApp handoff.

Column context uses tooltips instead of explanatory table paragraphs. Below 760px the table keeps Customer, Points and both contact buttons; other figures remain in the customer screen. Add customer stays visible on mobile. Separate GYVFT verified payments, setup-email actions, requirements and complete histories live behind the name. Aarla and GYVFT payment totals are never added together because they can overlap.

Search and pagination are server-side, in pages of 25, rather than filtering the old 200-account directory snapshot. Accounts without rewards wallets remain visible. Multiple matching wallets can be inspected separately; an email match is never treated as verified ownership.

## Sorting

Click Customer, Purchased, Points, Gifts or Open to toggle ascending/descending sorting. Sorting applies before pagination across the matching customer list, with stable ID tie-breaks; changing the sort returns to page one. The initial view remains newest first. Native name/points/project sorts stay in a read-only database transaction.

Purchased is a live external total. Only this explicit sort fetches totals for all matching customers, in groups of 25 with at most two provider calls active and a bounded time budget. Confirmed zero spend remains distinct from unavailable/sample totals, which sort last in either direction. Currencies are grouped instead of compared as equivalent money. The response includes the displayed purchase totals, avoiding a second visible-page fetch. Searches above 1,000 matches must be narrowed. Connections are released before provider work. No customer/wallet/Shopify writes accompany sorting.

## Customer rewards detail

Click a customer name, then **Rewards**. The selected wallet opens directly when unambiguous, or lists matches when more than one wallet needs inspection. The Gifts tab reads only the selected account’s published projects/enquiries, in pages of 25. The same customer explorer is available near the top of `/operations/rewards`.

Detail shows recorded available, pending, reserved, used, earned, expired and adjustment-debt points; account/wallet identity and verification state; allocation/review counts; rewards activity; and coupon/redemption history. Coupon states distinguish active, used, confirmation-pending and released records. Stored order references link to the matching Aarla Shopify order when available. Occasion coupons are labelled as offers, rather than points spent from the wallet.

Activity and coupons have independent **Load more** actions. Ledger pagination uses exact bigint ID strings; coupon pagination retains microsecond timestamp precision and UUID ordering. Older history is not clipped to the customer's former 30-activity/10-coupon view.

## Where points came from

The customer Rewards screen explains the recorded balance as order earnings plus manual credits, less used, reserved, expired and manually removed points. It reports the imported order count and last successful Shopify order-sync timestamp separately from programme state. A purchase total alone never proves that reward history has been imported.

Order sources are independently paginated, with expandable eligible amounts, recorded points, fractional-spend carry, approval/review/exclusion reason, payment hold, expiry and use/removal details. The SQL calculation window precedes pagination so carry remains correct on later pages. Manual credits show their saved Operations reason and never count as orders. Zero-balance reasons distinguish no wallet, missing import history, allocation approval, review, exclusions, hold, spend below a whole point, use, reservation, expiry, removals and debt. Stale recorded calculations are flagged; viewing never reconciles or credits points.

The unchanged earning rule is one point per ₹50 of eligible merchandise after discounts/tax (shipping excluded), held for 14 days after successful payment. Approved older orders do not wait another 14 days from signup/import. `/api/cron/rewards` is configured daily at 03:45 UTC / 09:15 IST. It refreshes due wallets and existing reservations even while the programme is paused; new Shopify order syncing requires the programme enabled. Configuration is not evidence of a successful production job run, which was not verified during this release.

## Read-only boundary

All new database report services use `REPEATABLE READ, READ ONLY` transactions. They do not call the wallet reconciliation function, create accounts/wallets, verify email, allocate points, send invitations or issue native coupons. The transaction is released before any Shopify purchase-total request. Existing one-connection pooling remains in place.

Balances represent saved lots. When maturity or expiry recalculation is due, the view explicitly flags it and shows the last calculation time. The existing **Check reserved coupons** action remains the explicit way to refresh settlement/recalculation; viewing a customer does not silently change their points.

New reads use the existing operator-secret API boundaries, strict input validation and no-store responses. Search strings are parameters and literal wildcard characters are escaped. Financial aggregates are computed separately from project counts to avoid joins multiplying totals. Private customer details are not shipped in public page HTML.

Browsing requires no migration or point writes. The 50-point joining bonus remains a proposal.

## Explicit manual point adjustments

The Rewards screen offers Add points / Remove points, a whole-number amount and a required reason. Preview change shows the available balance before/after; Apply adjustment commits it. Preview reconciliation runs in a rolled-back transaction. Browsing customer reports remains read-only.

First use asks the owner to enable private adjustment records in this screen. The additive, checksum-pinned `20261130000003_reward_adjustments.sql` adds an audit table and a default-zero removed counter. It requires existing rewards storage, is excluded from generic customer setup and deletes no customer records. No production SQL or real balance changes are run during development.

Apply locks the wallet and validates a ten-minute signed preview bound to the input/current source, balance and reservation snapshot. Stale/tampered previews fail atomically. Exact retries return the original receipt; reused IDs with different input fail. The reason and before/after amounts are saved in adjustment history and rewards activity. Inactive/sample customers are rejected.

Credits are available immediately and expire after 365 days. They reuse redeemable lots through explicit `gyvft://points/<request-id>` administrative sources with zero sale value and excluded classification. These are not Shopify orders/customers, never enter provider requests and are excluded from native order counts. Existing verification, redemption cap and non-stacking rules remain. Adjustments issue no messages or coupons automatically.

Removals consume unreserved available lots, earliest expiry first; pending/reserved/used points are protected. After an underlying earning refund, the effective removal is reduced with a ledger event to avoid invented debt. The original removal remains on its source and applies again if that earning recovers. Genuine debt from spent/held points remains. Manual additions are blocked on debt-bearing wallets until the debt is resolved.

## Access to prepared accounts

The account email is unique. Public signup with an existing email cannot create a second account or replace its password. The existing **Send setup email** action invites the customer to choose a password on the same account; the link is valid for seven days. Forgot password is another recovery path. Rewards-wallet ownership still requires the existing email verification. This release does not send a welcome-email batch or change that authentication flow.

## Validation

Disposable local database tests cover recorded balances, no-write snapshots, complete history pagination, bigint/microsecond cursors, customer isolation, unverified email matches, stale calculation flags, table counts, literal searches, pagination, purchase lookup failures and operator access. Purchase queries are validated against Admin API 2026-10. Browser checks use fictional customers and intercepted provider/report responses; live production account data and Shopify credentials remain owner-side checks.

Manual-adjustment fixture tests additionally cover no-write previews, exact replay, stale/tampered inputs, wallet isolation, reserved-point protection, refund/debt handling, credit expiry and coupon reservations. Browser checks cover 390/1007/1440px layouts, profile navigation and explicit preview/cancel/apply using fictional data.

## WhatsApp recipients

Own-name address fallback also recognises a surname initial when the full first name and remaining initials match. A domestic Indian mobile prefix such as `09876543210` becomes `+919876543210`; explicit international prefixes remain intact. A different full surname, different first name or ambiguous record still requires manual selection.

If a setup email fails, **Email not confirmed** opens the failure category and support reference below the full button row. Temporary transport failures receive one bounded retry with the same body and idempotency key. Quota/credential rejections need their stated action. A failed or in-flight invitation keeps its request ID across table/profile refresh, so Retry continues that invitation. These controls do not create another customer account.

Recovery/filter verification: production build/typecheck and focused lint passed; 418 unit checks and 53 disposable database checks passed (62 existing skips), plus 23 browser checks. Coverage includes domestic-zero and surname-initial contact formats, quota versus transient errors, identical retry bodies/IDs across refresh, error placement below the full action row, all eight onboarding filters, search, pagination and keyboard/pressed-state feedback. The three reported contact formats were checked read-only against the actual formatter. The historical production send failure was not replayed; its original provider cause remains unverified.

Pending-account rows show all three contact actions in the suggested order **WhatsApp Intro → Email → WhatsApp Signup**. They remain available independently so operators can record earlier outreach or handle a different order. Email uses the existing setup-invitation action and shows a tick when accepted by the email provider. It does not claim delivery.

For either WhatsApp message, review/open the draft, send it in WhatsApp, then choose **I’ve sent it** in the GYVFT preview. You can also use this action for a message sent earlier. Only that explicit confirmation saves a tick; opening a chat never does. Hover the ticked button for the recorded time in India time. These are Operations confirmations, not WhatsApp delivery/read receipts. Marks persist in the existing private customer event stream; retries do not duplicate them. No message text, phone number or new storage migration is involved.

Contact-action verification: production build/typecheck and focused lint passed; 416 unit checks passed with 62 existing skips, 26 disposable database checks passed, and 15 browser checks passed. Checks cover inline buttons at 360/390/1007/1440px, invitation targeting, no automatic sends, failed confirmation/retry, saved ticks after reload, duplicate prevention, customer isolation and anonymous/invalid request rejection. Browser email and WhatsApp actions use fictional contacts and intercepted handoffs.

Messages open WhatsApp's direct `api.whatsapp.com/send` link. The `wa.me` redirect was observed corrupting emoji into replacement characters; direct, once-encoded UTF-8 links preserve emoji and paragraph breaks. Refresh Operations and open a fresh preview after this fix. Sending remains manual in WhatsApp.

Both customer WhatsApp buttons prefill the phone on the matched Aarla customer record, including from the customer detail screen. Prefer the primary phone; if it is empty, use the default-address phone only when the full address name matches the Shopify customer name (ignoring case, spacing and punctuation). Indian address numbers receive +91; other countries need an explicit international prefix. The existing purchase lookup supplies the contact without another request or saved account change. You can edit the number for one message. Missing/invalid contacts and conflicting or incomplete matches require entering a number or choosing a WhatsApp contact. Other recipients' address phones are not substituted. Opening WhatsApp still requires reviewing and manually sending the message.

Recipient-prefill validation: production build/typecheck and focused lint passed; 23 disposable database checks and two message/URL unit checks passed, including own-address fallback, primary-phone precedence, other recipients and foreign-number handling. Seven browser checks cover mobile/desktop handoffs, customer details, per-message edits and late lookups; all handoffs are intercepted. Both queries validate against the pinned Admin API 2026-10 schema. No live customer message or record change was executed.
