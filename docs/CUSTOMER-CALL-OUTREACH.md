# Customer outreach calls

Operations → Customers has an **Outreach** action for each customer, also available in the customer profile. It opens two templates with a verified contact link when available, a calling script, purchase details and outcome buttons. Named operators, including Kalai, can open and record without the common secret; the authenticated operator is passed by the existing server access wrapper. The `kalai` username uses Kalaivani in the spoken script. Other named users use their saved display name.

## Initial follow-up

The template becomes available four full days after the first provider-accepted invitation to the customer's current email. The latest current-recipient invitation must still be accepted with provider proof and no bounce, complaint, suppression or failure. A resend does not reset the first successful invitation's clock. Missing/unconfirmed, corrected-address or younger invitations show the reason and due time rather than an actionable call script. All dates shown to staff use IST.

The script greets the customer and mentions one distinctive item from their latest five Aarla orders when available. A disclosure contains the retrieved product list; truncated line items are labelled. Unavailable purchases produce an explicit warning and a general thank-you opening, never an invented product. The script mentions WhatsApp only if the existing introduction sent mark is recorded. If account setup is already recorded, it asks about exploring GYVFT rather than asking them to register again. Provider acceptance is evidence of sending, not acknowledgement by the customer.

## Order feedback

The template finds the most recent qualifying **fully delivered** Aarla order whose delivery is 1–7 elapsed days old, inclusive. It reads native `Fulfillment.deliveredAt`, not order creation or fulfillment time. Active shipments must all be successful and have delivery timestamps; cancelled/failed shipment attempts do not establish delivery. Partial, unconfirmed, test and cancelled orders do not qualify. For split shipments, the last active delivery completes the order. An older order delivered this week can qualify; an order created this week without delivery proof cannot.

The lookup uses exact current-email identity or an unambiguous existing native customer link, never creates/links a customer, and reads at most five pages of ten orders updated within seven days. Native calls occur outside database transactions. Ambiguous links, incomplete pages, unavailable permissions and provider failures produce a retryable confirmation error, not a misleading empty result. A confirmed empty result says **No recent orders delivered 1–7 days ago** and exposes no outcome buttons.

References: Shopify [Order](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Order) and [Fulfillment](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Fulfillment). The generated query is validated against the application's 2026-10 schema.

## Recording outcomes

Initial follow-up offers Already registered, Help with signup, Interested in gifting, Call back, No answer, Wrong number and Not interested. Feedback additionally offers Happy with order and Needs help instead of the two signup outcomes. Choosing an outcome explicitly saves one record; opening, copying or clicking the phone link records nothing. An outcome describes the call, not a signup, email delivery, provider unsubscribe or completed follow-up task. No emails, WhatsApp messages, invitations or points are generated.

Records reuse the existing private customer activity stream (`message.sent`, operation `operations-call-outreach`, code `CALL_OUTCOME_RECORDED`), with template/version, invitation or order basis, outcome and server-resolved operator identity. This communication-event namespace records a call result, including unsuccessful attempts; it must not be interpreted as message delivery. No call audio, transcript or free-text notes are stored. Ten recent results appear in the dialog with operator and time; complete records remain in the existing event store. The normal named Operations audit also records each write.

The server checks eligibility and customer identity again on save. Feedback rechecks native delivery evidence outside the write transaction, then checks identity and the delivery window under the account lock. Exact UUID retries replay the stored receipt even if the window has since expired. Reusing the same key for a different account, actor, template, basis or outcome is rejected. The browser retains an uncertain save's original key and payload for Retry; it never declares an outcome saved before receiving a valid timestamp.

## Release and checks

No new migration, environment variable or production customer backfill is required; existing customer event, invitation and named Operations storage is reused. Deployment does not provision staff accounts or make real calls. Kalai uses her already provisioned personal login; if owner activation has not been completed, the existing Team setup remains the prerequisite for individual access.

Coverage includes four-day and 1–7-day boundaries, split shipment delivery, pagination completeness, current-recipient/first-invitation checks, product/WhatsApp script choices, same-key retries, stale identity/order rejection, and a real disposable-SQL test of Kalai's signed-in API access and named audit. Browser checks cover mobile/desktop, not-yet-due and empty feedback states, history, telephone links, unknown-save retries and preservation of existing contact controls.
