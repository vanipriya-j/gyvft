import type { Metadata } from "next";
import { CustomerHelp } from "@/components/public/customer-help";
export const metadata: Metadata = {
  title: "Help & customer guide",
  description:
    "How to use GYVFT: set up your account, save people and occasions, plan gifts, review quotes and artwork, and use your Aarla savings and rewards.",
  alternates: { canonical: "/help" },
};
export default function HelpPage() {
  return <CustomerHelp />;
}
