# System-confirmed calling lists

The owner requested customer names, phone numbers, prior purchases and a personalised calling script, restricted to customers whose invitation emails have individual evidence in GYVFT. Cohort membership and account preparation do not prove an invitation was sent.

`list_confirmed_outreach` is a read-only MCP tool requiring `gyvft:operations:read`. Existing grants with only request/option access must reconnect and explicitly authorise Operations read; deployment never broadens a grant. The same report is available through the authenticated Operations requests endpoint with `op: "confirmed_outreach"`. Named operators may read it. No new migration or environment variable is required.

## Evidence and exclusions

The latest invitation addressed to the account's **current email** must have accepted state, a provider message ID and an accepted timestamp. Bounced, failed, suppressed and complained messages are excluded. A failed latest retry excludes the account even if an older invitation succeeded. An old typo address cannot confirm a corrected address. Welcome emails, open/click reports and cohort statistics never substitute for invitation-send evidence. Provider acceptance is labelled `accepted_by_provider`, not recipient acknowledgement; `email_confirmation: "delivered"` additionally requires the recorded delivery timestamp.

The result includes the account ID, name, email, actual registration timestamp if present, mail ID, provider ID, recipient and send/delivery timestamps. A WhatsApp introduction is labelled `sent_mark_recorded` only when the existing explicit Operations introduction sent mark exists. This is an operator's saved confirmation, not a WhatsApp delivery/read receipt. Opening a chat or marking the signup reminder does not confirm the introduction. By default the report requires email evidence and returns WhatsApp status when available; `require_whatsapp: true` restricts it to both. Scripts must claim WhatsApp sending only for rows with this evidence.

Inactive, demo and merged duplicate accounts are excluded. Owner-designated business holds are excluded using the existing source-safe fingerprint convention. These are exact normalised name matches, not a general retail classifier: renamed accounts or newly designated businesses require updating the holds. The report never changes classification or financial records.

## Pagination and document workflow

Inputs are strict: optional UUID `after`, integer `limit` from 1 to 50 (default 20), `email_confirmation` (`sent` or `delivered`, default `sent`), and `require_whatsapp` (default false). Follow `next_after` until null, including when a page contains only excluded businesses and has no customers. Every page runs a repeatable-read, read-only transaction; separate pages can reflect later evidence changes. `checked_at` identifies each check.

Match returned customer emails/names to authorised Aarla customer/order reads for phone and purchases, retaining own-customer phone verification. Missing or conflicting matches must remain unresolved, never guessed. The report itself does not fetch Aarla history or assert consent to a call. A calling document can show **Name : Number**, a recent-purchases list and “You've previously ordered from us, including…” with one distinctive product. Include the correct message-history sentence using the returned evidence and do not ask the caller to manually recheck GYVFT rows.

This operation performs no mail send, WhatsApp mark, invitation, point grant, account creation or mutation-command reservation. SQL fixture coverage exercises evidence, failures, current-recipient/latest-invitation checks, pagination, exclusions, the scoped MCP route and unchanged record counts. Live customer confirmation remains unavailable to an agent until its connection has the Operations read grant.
