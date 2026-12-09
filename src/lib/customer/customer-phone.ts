import { whatsAppPhoneNumber } from "./whatsapp-messages";
export type CustomerContactNode = {
  defaultPhoneNumber?: { phoneNumber: string } | null;
  displayName?: string;
  defaultAddress?: {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    countryCodeV2: string | null;
  } | null;
};
export function customerPhone(node: CustomerContactNode | undefined) {
  const primary = node?.defaultPhoneNumber?.phoneNumber?.trim();
  if (primary) return whatsAppPhoneNumber(primary);
  const address = node?.defaultAddress;
  const normalName = (name: string) =>
    name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const customerName = normalName(node?.displayName || "");
  const addressName = normalName(
    [address?.firstName, address?.lastName].filter(Boolean).join(" "),
  );
  const customerParts = customerName.split(" "),
    addressParts = addressName.split(" ");
  const initialMatch =
    customerParts.length >= 2 &&
    customerParts.length === addressParts.length &&
    customerParts[0].length > 1 &&
    customerParts[0] === addressParts[0] &&
    customerParts
      .slice(1)
      .every(
        (part, i) =>
          part === addressParts[i + 1] ||
          ((part.length === 1 || addressParts[i + 1].length === 1) &&
            part[0] === addressParts[i + 1][0]),
      );
  if (!customerName || (customerName !== addressName && !initialMatch))
    return "";
  const phone = address?.phone?.trim() || "";
  // Only infer India's country code for an address explicitly in India.
  if (phone && address?.countryCodeV2 !== "IN" && !/^(?:\+|00)/.test(phone))
    return "";
  return whatsAppPhoneNumber(phone);
}
