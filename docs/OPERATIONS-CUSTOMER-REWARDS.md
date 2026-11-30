# Operations customer table and rewards history

The customer directory at `/operations/customers` is a searchable, paged table. It is also reachable from the existing Operations Customers navigation. The operator enters the same Operations secret; customer sign-in is separate.

## What the table shows

- Customer name/email, active or password-setup-pending status, and the setup email state.
- **Total purchased · Aarla:** Shopify's live lifetime customer spend and order count. Only visible accounts are queried. Stored customer links and matching wallets are used first; unlinked accounts can be looked up by exact current email. Lookup never creates, binds or updates a customer. Missing, partial or failed results stay **Not confirmed**, with retry; they are not displayed as ₹0. Sample accounts do not contact Shopify.
- **GYVFT paid:** the separate sum of verified custom-gift payment totals. It is not added to the Aarla total because a fulfilled gift can also have a Shopify order.
- Recorded available rewards, pending hold and reserved points, plus a recalculation-due flag.
- Confirmed gift-project count, delivered count and open enquiries/gift projects. Drafts are excluded. Open requests links to the active worklist for that email.
- View rewards, view gifts, add a requirement and the existing secure setup-email action. Opening the table does not send an email.

Search and pagination are server-side, in pages of 25, rather than filtering the old 200-account directory snapshot. Accounts without rewards wallets remain visible. Multiple matching wallets can be inspected separately; an email match is never treated as verified ownership.

## Customer rewards detail

**View rewards** opens the selected wallet directly when unambiguous, or filters the wallet list when more than one wallet needs inspection. The same customer explorer is available near the top of `/operations/rewards`.

Detail shows recorded available, pending, reserved, used, earned, expired and adjustment-debt points; account/wallet identity and verification state; allocation/review counts; rewards activity; and coupon/redemption history. Coupon states distinguish active, used, confirmation-pending and released records. Stored order references link to the matching Aarla Shopify order when available. Occasion coupons are labelled as offers, rather than points spent from the wallet.

Activity and coupons have independent **Load more** actions. Ledger pagination uses exact bigint ID strings; coupon pagination retains microsecond timestamp precision and UUID ordering. Older history is not clipped to the customer's former 30-activity/10-coupon view.

## Read-only boundary

All new database report services use `REPEATABLE READ, READ ONLY` transactions. They do not call the wallet reconciliation function, create accounts/wallets, verify email, allocate points, send invitations or issue native coupons. The transaction is released before any Shopify purchase-total request. Existing one-connection pooling remains in place.

Balances represent saved lots. When maturity or expiry recalculation is due, the view explicitly flags it and shows the last calculation time. The existing **Check reserved coupons** action remains the explicit way to refresh settlement/recalculation; viewing a customer does not silently change their points.

New reads use the existing operator-secret API boundaries, strict input validation and no-store responses. Search strings are parameters and literal wildcard characters are escaped. Financial aggregates are computed separately from project counts to avoid joins multiplying totals. Private customer details are not shipped in public page HTML.

No migration, data backfill or production data write is required for this UI. The 50-point joining bonus remains a proposal.

## Access to prepared accounts

The account email is unique. Public signup with an existing email cannot create a second account or replace its password. The existing **Send setup email** action invites the customer to choose a password on the same account; the link is valid for seven days. Forgot password is another recovery path. Rewards-wallet ownership still requires the existing email verification. This release does not send a welcome-email batch or change that authentication flow.

## Validation

Disposable local database tests cover recorded balances, no-write snapshots, complete history pagination, bigint/microsecond cursors, customer isolation, unverified email matches, stale calculation flags, table counts, literal searches, pagination, purchase lookup failures and operator access. Purchase queries are validated against Admin API 2026-10. Browser checks use fictional customers and intercepted provider/report responses; live production account data and Shopify credentials remain owner-side checks.
