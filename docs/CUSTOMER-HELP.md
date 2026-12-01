# Customer help guide

The public customer guide is at **https://www.gyvft.com/help**. Customers can read it without an account or a working database session. It is linked in the public desktop header, mobile quick links/menu, public footer, customer account header, sign-in navigation and account footer.

The guide covers setup invitations and recovery, people/preferences and sharing, occasions, circles/team briefs, private drafts and submitted requests, options/quotes/artwork, payment verification and delivery, the recurring 5% shopping benefit, reward rules/holds/reservations and support. It does not expose Operations instructions or promise a joining bonus, automated WhatsApp delivery or automatic ordering from calendar dates.

`src/content/customer-help.ts` is the content source. Keep labels and steps aligned with the actual customer screens. The earning rate comes from the shared rewards policy. `src/components/public/customer-help.tsx` filters answers locally without sending search text to an API or putting it in the URL. Topic anchors are shareable, answers use native expandable details, and users can expand all answers. The responsive design keeps the existing fonts/colours and places search near the top on mobile. The internal `USER-MANUAL.md` remains a historical owner/rollout reference and links customers to this guide instead.

There is no schema change, customer write, email batch or production reward allocation in this release.

Validation uses public HTTP reads and desktop/mobile browser checks for discoverability, search, expansion, recovery links, anchors, empty results and overflow. The customer page is generated statically and contains no customer-specific data.
