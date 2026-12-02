export const onboardingFilters = [
  "all",
  "invited",
  "delivered",
  "opened",
  "clicked",
  "activated",
  "signedIn",
  "acted",
] as const;
export type OnboardingFilter = (typeof onboardingFilters)[number];
export const onboardingTiles = [
  { filter: "all", total: "prepared", label: "Accounts in cohort" },
  { filter: "invited", total: "invited", label: "Invitations sent" },
  { filter: "delivered", total: "delivered", label: "Delivery confirmed" },
  { filter: "opened", total: "opened", label: "Open reported" },
  { filter: "clicked", total: "clicked", label: "Click reported" },
  { filter: "activated", total: "activated", label: "Account set up" },
  { filter: "signedIn", total: "signedIn", label: "Signed in" },
  { filter: "acted", total: "acted", label: "Took next step" },
] as const;
