# GYVFT customer campaigns

Operations → **Campaigns** (`/operations/campaigns`) manages a customer message plus a one-time point bonus and its results. This is separate from legacy Studio marketing campaigns.

## New Year 2027

The prepared recipe thanks customers, sends a Happy New Year greeting and allocates **50 points** to every active, non-demo GYVFT account created before **1 January 2027, 00:00 IST**. Prepared accounts count. It begins on the daily **09:05 IST** pass, with another pass at **09:20 IST**. This is a New Year bonus, not a recurring signup bonus. Existing earning, non-stacking and 25% redemption rules stay in place.

1. Open Campaigns with the existing Operations secret. If needed, approve **Enable campaigns** in that screen. It adds only the pinned campaign storage; it does not enrol customers, send mail or credit points. No infrastructure key is requested in this workflow. Earlier rewards and onboarding storage must already be installed.
2. Select **Review New Year campaign**. Preview the email, current audience and maximum face-value point commitment. The audience can grow until the cutoff. The screen uses IST explicitly, independent of the operator's browser timezone.
3. Tick the message-and-bonus confirmation and **Schedule campaign**. Until this action succeeds, the recipe is only a preview and nothing is scheduled in the application. A scheduled campaign can be cancelled before it starts.

The authenticated deployment must have the existing `RESEND_API_KEY` and `CRON_SECRET` configured. The panel reports either missing configuration; it does not expose credentials. Deployment does not run production migrations or schedule this campaign. An additional ChatGPT task checks campaign results on New Year morning; it does not substitute for application activation/scheduling and never creates another overlapping campaign.

## Audience, points and recovery

The first due pass freezes eligible active accounts, including new accounts created after scheduling but before the cutoff. Each campaign/account pair is unique. Demo and inactive accounts are excluded. A later email/active-status change is held instead of sending to an obsolete address. Existing bounce/complaint/suppression records suppress sending without deleting an account's point entitlement.

An account-bound wallet with the same email receives an immediate, audited bonus lot. No wallet is linked by email alone, no Shopify customer/order/coupon is created by campaigns, and ordinary order histories are not imported. Unconnected accounts retain a claimable entitlement, visible on their Rewards page; normal secure rewards verification claims it in the same transaction. An already verified customer can select **Add bonus to my rewards**. Bonuses expire 365 days after the campaign date; a late claim does not extend expiry. Credits use the existing administrative source namespace and keep their campaign reason through reconciliation and manual adjustments.

The worker claims at most 200 linked accounts and submits up to five immutable batches of 100 emails per invocation, within its time budget. The second daily pass and **Process pending** continue remaining work; large audiences may require more passes and should be reviewed before launch. There is no claim that every arbitrary-size audience finishes in one invocation. Pending bonuses are not spendable before they reach a wallet.

Every email batch freezes its recipient order, complete sender/body and retry key before leaving the database. Provider calls do not hold a database transaction. Strict batch validation preserves response ordering. Retries use the exact saved body and key, stop after eight attempts or 23 hours, and never silently generate a new key after an uncertain delivery. Held batches need review. Accepted mail is not sent again; account/campaign credit receipts prevent duplicate points.

## Reporting

Campaign tiles show audience, credited accounts, pending bonuses, emails accepted by the provider, delivered, opens/clicks reported, and points actually spent from campaign bonus lots. Per-account rows show credit and delivery state. Existing signed provider callbacks and separate signed open/click links collect minimal milestones. Opens/clicks can include proxies and scanners. Bonus usage is not proof that the email caused a purchase; this version does not claim attributed revenue, sign-in attribution or experimental lift.

The new storage is three private RLS-protected tables, checksum-pinned in `campaigns-activation.ts`, outside generic customer setup. No customer data or real balances are changed during development or deployment. Tests use only isolated localhost fixtures and fictional mail.
