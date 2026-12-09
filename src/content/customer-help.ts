import { rewardsPolicy } from "@/lib/rewards/policy";
export type HelpQuestion = {
  id: string;
  question: string;
  answer: string[];
  steps?: string[];
  links?: { label: string; href: string }[];
  keywords?: string;
};
export type HelpTopic = {
  id: string;
  title: string;
  intro: string;
  questions: HelpQuestion[];
};
export const customerHelp: HelpTopic[] = [
  {
    id: "account",
    title: "Getting started",
    intro: "One account for your people, plans and Aarla benefits.",
    questions: [
      {
        id: "create-account",
        question: "How do I start?",
        answer: [
          "You can start with one person or one occasion. A gift can come later.",
        ],
        steps: [
          "Choose Create account and use the email you want to keep for GYVFT and Aarla.",
          "Set your password, then sign in to My GYVFT.",
          "Open About me from the account menu to add your name and gifting preferences.",
        ],
        links: [
          { label: "Create an account", href: "/account/login?mode=signup" },
          { label: "Sign in", href: "/account/login" },
        ],
        keywords: "register onboarding first time",
      },
      {
        id: "invited-account",
        question: "Aarla invited me. Do I need another account?",
        answer: [
          "Use the same email address that received the invitation. Open the setup email, choose your password and sign in. Your prepared account and any records already linked to it stay together.",
          "If signup says that your email already has an account, use Sign in or Forgot password. Contact us if you cannot find the invitation or your expected records.",
        ],
        links: [
          { label: "Recover access", href: "/account/login?mode=forgot" },
        ],
        keywords: "welcome invitation claim existing email setup",
      },
      {
        id: "password",
        question: "I forgot my password, or my link has expired. What next?",
        answer: [
          "Choose Forgot password on the sign-in screen and enter your account email. Check your inbox and spam folder, then use the newest email link to choose a password.",
          "An expired or already-used link can be replaced with a fresh one. After changing your password, sign in again.",
        ],
        links: [
          { label: "Reset my password", href: "/account/login?mode=forgot" },
        ],
        keywords: "reset login sign in expired email",
      },
      {
        id: "find-my-records",
        question: "Why can’t I see my earlier gifts or Aarla rewards?",
        answer: [
          "Check which email you are signed in with. A different email may belong to a different GYVFT account or Aarla customer record.",
          "An Aarla purchase and a GYVFT custom-gift request are different records. Older purchases may still need to be imported or reviewed for rewards. Contact us with your account email and the order or gift reference; we can check the link.",
        ],
      },
    ],
  },
  {
    id: "people",
    title: "People & preferences",
    intro: "Keep the small details that make a gift personal.",
    questions: [
      {
        id: "my-preferences",
        question: "Where do I save my own likes and dislikes?",
        answer: [
          "Open the account menu, choose About me and follow Review gifting preferences. Add what you enjoy and what you would rather avoid.",
          "Your own profile preferences are separate from the private notes you keep about other people. Sharing settings control what connected people can see.",
        ],
        links: [
          { label: "About me", href: "/account/profile" },
          { label: "My gifting preferences", href: "/account/profile/tastes" },
        ],
        keywords: "tastes interests favourites allergies avoid",
      },
      {
        id: "add-person",
        question: "How do I add someone and remember what they like?",
        answer: [],
        steps: [
          "Open the account menu and choose Your people.",
          "Choose Add a person and enter their name and relationship.",
          "Save the useful details you know: interests, things to avoid, a favourite place or a shared memory.",
          "Open that person again whenever you want to update your notes.",
        ],
        links: [{ label: "Your people", href: "/account/people" }],
        keywords: "friends family recipients private notes",
      },
      {
        id: "person-invitation",
        question: "What happens if I invite someone to connect?",
        answer: [
          "When they accept an invitation, they control the profile details they share. Their shared preferences appear separately from your private notes.",
          "Adding someone’s email or sending an invitation does not automatically reveal their account, preferences or gift history.",
        ],
      },
    ],
  },
  {
    id: "occasions",
    title: "Occasions",
    intro: "Make room for the days you want to make special.",
    questions: [
      {
        id: "add-occasion",
        question: "How do I add a day and start planning a gift?",
        answer: [
          "An occasion can be for you, someone else, a gathering at home, a team or a tradition. It does not have to be a birthday.",
        ],
        steps: [
          "Open Occasions and choose Add an occasion.",
          "Add a title and date, and connect it to a person if that helps.",
          "Choose a yearly repeat when appropriate and save.",
          "When you are ready, choose Plan this gift from the occasion.",
        ],
        links: [{ label: "Open Occasions", href: "/account/occasions" }],
        keywords: "anniversary functions return gifts celebration events dates",
      },
      {
        id: "occasion-repeat",
        question: "Can I change a date or make it repeat every year?",
        answer: [
          "Open the occasion to edit its details or yearly-repeat setting. Keep the occasion date separate from the date you need a gift delivered.",
          "A yearly occasion on 29 February is shown on 28 February in a non-leap year. Delivery timing still needs confirmation from Aarla.",
        ],
      },
      {
        id: "occasion-automatic",
        question: "Does adding an occasion automatically order a gift?",
        answer: [
          "Saving an occasion helps you plan. It does not place an order, take payment or guarantee a delivery date. Start a gift request when you want Aarla’s help.",
          "Dates you add privately are separate from occasions deliberately shared inside a circle.",
        ],
      },
    ],
  },
  {
    id: "circles",
    title: "Circles & team gifting",
    intro: "Bring a family, community or team together.",
    questions: [
      {
        id: "circle-start",
        question: "What is a circle, and how do I use one?",
        answer: [
          "A circle is a shared space for a group’s people and occasions. You can create a circle or accept an invitation to join one.",
        ],
        steps: [
          "Open Circles and create a circle or open one you belong to.",
          "Add the relevant people and invite members when you want them to participate.",
          "Add shared occasions inside that circle.",
          "Start a gift request with the group’s context when you are ready.",
        ],
        links: [{ label: "Open Circles", href: "/account/circles" }],
      },
      {
        id: "circle-privacy",
        question: "Can circle members see all my private information?",
        answer: [
          "Your private people notes and personal occasions are not automatically shared with a circle. Review the sharing choices inside the circle and on your profile.",
          "Owners, admins and members have different controls. Belonging to a circle does not automatically authorise someone to buy or approve spending for an organisation.",
        ],
      },
      {
        id: "team-requirement",
        question: "How do I request gifts for a company or several recipients?",
        answer: [
          "Describe the group, quantity, budget and occasion in your gift brief. For company billing, include the legal name, GST details and bill-to address when relevant.",
          "Tell Aarla whether you need one office delivery, several destinations, individual deliveries or collection. The billing address and gift destinations can be different. Aarla will confirm the delivery plan, charges and any missing information before fulfilment.",
        ],
        links: [{ label: "Start a gift request", href: "/account/gifts/new" }],
        keywords:
          "B2B bulk office employees home split delivery GST invoice business return gifts",
      },
    ],
  },
  {
    id: "gift-requests",
    title: "Requesting a gift",
    intro: "Tell the story first. Work out the details together.",
    questions: [
      {
        id: "new-request",
        question: "How do I ask Aarla to curate a gift?",
        answer: [],
        steps: [
          "Choose Start a gift from My GYVFT, or Plan this gift from an occasion.",
          "Describe the person or group, the occasion and what you want the gift to communicate.",
          "Add quantity, budget, timing and delivery cities. Say whether the budget is per recipient or for the whole request.",
          "Review your answers, then submit the request to Aarla.",
          "Follow it in My gifts and reply to any questions there.",
        ],
        links: [
          { label: "Start a gift request", href: "/account/gifts/new" },
          { label: "My gifts", href: "/account/gifts" },
        ],
        keywords: "brief story request submit enquiry requirements",
      },
      {
        id: "save-draft",
        question: "Can I begin before I know every detail?",
        answer: [
          "Yes. Save a private draft while you work out the details. A private draft is not a submitted enquiry for Aarla to act on.",
          "Share what you know about headcount, budget and timing. If addresses or other details are not ready, say so in the brief so Aarla can confirm the next step.",
        ],
      },
      {
        id: "request-status",
        question: "Where do I see progress, messages and my next step?",
        answer: [
          "Open My gifts, then open the relevant gift or request. Its overview shows the current status and next action. Use the gift’s sections to find the brief, options, quote, design, payments or delivery information when those steps are available.",
          "Keep questions and changes in that gift’s conversation so everyone can follow the same request.",
        ],
        links: [{ label: "View My gifts", href: "/account/gifts" }],
      },
      {
        id: "change-brief",
        question: "Can I change a request after submitting it?",
        answer: [
          "Open the gift and use the available edit or change-request action. If the fields are no longer editable, message Aarla from that gift with the change you need.",
          "Changes can affect price or timing. Aarla must confirm them before they become part of the agreed order.",
        ],
      },
    ],
  },
  {
    id: "options-approvals",
    title: "Options, quotes & artwork",
    intro: "Choose, review and approve the version you want made.",
    questions: [
      {
        id: "choose-option",
        question: "How do I choose or customise a gift option?",
        answer: [
          "When Aarla publishes options, open them from your gift. Review the images and contents, then use the available workspace controls to customise products, personalisation, quantities or packaging.",
          "Select the option you want quoted. An indicative option price is a guide; the published quote is the price to review before committing.",
        ],
      },
      {
        id: "quote-approval",
        question: "What should I check before approving a quote?",
        answer: [
          "Check the selected gift and quantity, personalisation, packaging, taxes, delivery charges, destinations, timing and payment terms. Ask for changes if anything is unclear.",
          "Approve the exact quote version you have reviewed. If a new version is published, review that version too. Choosing an option alone does not approve the final quote.",
        ],
      },
      {
        id: "artwork-approval",
        question: "How do I approve artwork or request a correction?",
        answer: [
          "Open the design or artwork section of your gift. Check names, spelling, logos, colours, sizes and placement against the displayed version. Use Request changes with a clear note, or approve that version when it is ready.",
          "Once production has started, artwork and order changes may be locked. Message Aarla promptly if you need help.",
        ],
      },
      {
        id: "save-ideas",
        question: "Can I save an idea without ordering it?",
        answer: [
          "Save the ideas or stories you like, then find them again under Your saved ideas in the account menu.",
          "Past gift stories are inspiration. Availability, materials and prices for a new gift still need confirmation.",
        ],
        links: [{ label: "Your saved ideas", href: "/account?view=saved" }],
      },
    ],
  },
  {
    id: "payments-delivery",
    title: "Payments & delivery",
    intro: "Follow the agreed steps on your gift.",
    questions: [
      {
        id: "gift-payment",
        question: "How do I pay for a custom gift?",
        answer: [
          "Open the payment request on your gift and follow its current instructions and amount. Review the published payment terms for the advance and any balance due.",
          "Where a payment QR is provided, you can use it with your UPI app. Record the payment reference and attach proof when requested. Submitting a reference or screenshot is followed by payment verification; it is not the same as a verified receipt.",
        ],
        links: [
          { label: "My gifts", href: "/account/gifts" },
          { label: "Payments & receipts", href: "/account?view=payments" },
        ],
        keywords: "advance balance QR UPI proof paid receipt screenshot",
      },
      {
        id: "gift-delivery",
        question: "Where do I provide delivery details and see updates?",
        answer: [
          "Use the delivery section on your gift to provide the requested contact and address details. Tell Aarla if the gifts go to an office, several destinations, recipients’ homes or are being collected.",
          "Dispatch and tracking details appear when the team records them. A requested date is a planning preference until Aarla confirms it. Contact the team on that gift if a destination or deadline changes.",
        ],
      },
    ],
  },
  {
    id: "aarla-saving",
    title: "Your 5% Aarla saving",
    intro: "A benefit you can return to, rather than a one-off signup bonus.",
    questions: [
      {
        id: "shop-aarla",
        question: "How do I shop at Aarla with my 5% saving?",
        answer: [],
        steps: [
          "Sign in to GYVFT with your account email.",
          "Choose the Aarla shopping link or Shop with your 5% saving.",
          "Wait for GYVFT to confirm your personal code and open Aarla with it applied.",
          "Use the same email at Aarla checkout and check the discount before paying.",
        ],
        links: [{ label: "Open Aarla shopping", href: "/account/shop" }],
      },
      {
        id: "saving-repeat",
        question: "Is the 5% code only a welcome benefit?",
        answer: [
          "No. Return through your GYVFT account when you shop again. GYVFT checks for a live eligible code before creating another.",
          "Each code is personal, single-use and valid for 24 hours. The code’s expiry is separate from your ability to return to the GYVFT shopping benefit.",
        ],
        keywords: "coupon repeated every time session 24 hours",
      },
      {
        id: "saving-fails",
        question:
          "What if Aarla opens without the discount, or the code fails?",
        answer: [
          "Check that you entered through GYVFT, are using the same account email at checkout and have selected only one benefit. A code may already have been used or expired.",
          "Return to the GYVFT shopping page to check again. If it cannot confirm the code, send us the support reference shown on screen.",
        ],
        links: [{ label: "Check my Aarla saving", href: "/account/shop" }],
      },
    ],
  },
  {
    id: "rewards",
    title: "Aarla reward points",
    intro: "Understand earning, pending points and using your balance.",
    questions: [
      {
        id: "earn-points",
        question: "How are points earned, and when can I use them?",
        answer: [
          `The current programme earns 1 point per ₹${rewardsPolicy.paisePerPoint / 100} of eligible retail merchandise after discounts, excluding GST, shipping and gift cards. Fractions carry across orders.`,
          "Eligible points become available 14 days after confirmed delivery and have a 12-month validity period. Older orders without a confirmed delivery date stay pending. The hold runs from delivery, not signup or import.",
          "Custom quotes and wholesale orders are outside this retail rewards programme. Orders using a points redemption or an occasion offer do not earn new points.",
        ],
        links: [{ label: "Open Rewards", href: "/account/rewards" }],
        keywords: "calculate rate credit two weeks hold 14 days expire",
      },
      {
        id: "use-points",
        question: "How do I redeem points at Aarla?",
        answer: [
          "1 point is worth ₹1. Points can cover up to 25% of the order’s merchandise subtotal; you pay the remainder at Aarla. For example, using 100 points requires at least ₹400 of merchandise.",
        ],
        steps: [
          "Open Rewards and complete email verification if requested.",
          "Enter the whole number of available points you want to use.",
          "Review the saving and minimum merchandise subtotal shown.",
          "Choose Use points at Aarla, then check out using the same email.",
        ],
        links: [{ label: "Use my rewards", href: "/account/rewards" }],
      },
      {
        id: "zero-points",
        question: "Why are my points zero, pending or reserved?",
        answer: [
          "Pending points are awaiting delivery confirmation or still in the delivery hold. Reserved points are attached to a checkout code and are temporarily unavailable for another redemption.",
          "A zero balance can also reflect points already used or expired, orders awaiting review or allocation, excluded purchases, or purchase history that has not yet been imported. A store purchase total alone is not a rewards credit.",
          "Check your rewards activity and contact us with the order reference if something looks missing. Some manually created retail orders need the team to confirm eligibility before allocating points.",
        ],
        keywords:
          "missing points zero balance not credited draft orders review history",
      },
      {
        id: "unused-points-code",
        question: "What if I do not use a points code?",
        answer: [
          "A redemption code is single-use and valid for 24 hours. Use Continue with reserved points to return to an existing checkout.",
          "Unused points return after the code’s expiry and usage have been checked, unless the points themselves have expired. If the status is still being confirmed, use Check Aarla checkout or contact us.",
        ],
      },
      {
        id: "combine-benefits",
        question: "Can I combine points, the 5% saving and other coupons?",
        answer: [
          "Choose one benefit for the order: the regular 5% saving, a points redemption or an occasion offer. These benefits cannot be combined with one another or stacked with other discounts.",
          "The checkout shows the final discount. An order using a rewards redemption or an occasion offer earns no new reward points.",
        ],
        keywords: "stack coupon discounts savings redemption",
      },
      {
        id: "my-occasion-offer",
        question: "Are there offers for my own birthday or anniversary?",
        answer: [
          "Rewards lets you add your own birthday and anniversary and opt in to occasion offers. Eligible verified customers with a completed retail purchase can receive ₹150 off a ₹1,500+ retail purchase, once per occasion each year.",
          "The offer window opens seven days before your day and closes seven days after. These dates are separate from your gifting calendar and are fixed for 12 months after an offer is issued. Check Rewards for availability and current terms.",
        ],
        links: [{ label: "My own occasion dates", href: "/account/rewards" }],
      },
    ],
  },
  {
    id: "help",
    title: "When you need a hand",
    intro: "Find your way back or ask the team to check.",
    questions: [
      {
        id: "save-problem",
        question: "A page did not save or seems stuck. What should I do?",
        answer: [
          "Look for the save confirmation or any message asking you to retry. Check your connection before submitting again, and keep a copy of a long brief or message until it has been confirmed.",
          "For a payment, approval or reward checkout, check the recorded status before repeating the action. Send the team the gift or order reference and any support reference shown on screen.",
        ],
      },
      {
        id: "email-missing",
        question: "I am not receiving emails. What should I check?",
        answer: [
          "Confirm the email used for your GYVFT account and check spam or promotions folders. Use the newest setup, password-reset or verification email.",
          "You can also check the current status inside My gifts or Rewards. Contact us if an expected email still does not arrive.",
        ],
      },
      {
        id: "contact-team",
        question: "How do I contact Aarla or GYVFT?",
        answer: [
          "For an existing gift, message the team inside that gift so the conversation stays with the request. For account or rewards help, email hello@gyvft.com with your account email and the relevant gift or Aarla order reference.",
          "Include the action you tried and any support reference on screen. Your password is not needed.",
        ],
        links: [
          { label: "My gifts", href: "/account/gifts" },
          { label: "Email GYVFT", href: "mailto:hello@gyvft.com" },
          { label: "Talk to Aarla", href: "/book-a-discovery" },
        ],
      },
    ],
  },
];
