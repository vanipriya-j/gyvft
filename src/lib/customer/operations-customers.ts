import "server-only";
import { mergedAccountFilter } from "./account-merge-records";
import { withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import { intakeAccessFor } from "./operations-intake";
import {
  rewardPeopleForAccounts,
  rewardAccountAvailableJoin,
} from "@/lib/rewards/operations-report";
import { shopifyRequest } from "./shopify";
import { paise } from "@/lib/rewards/policy";
import { isDemoAccount } from "./demo-accounts";
import { whatsAppPhoneNumber } from "./whatsapp-messages";
import { outreachForAccounts } from "./operations-outreach";
import type {
  OperationsCustomerPage,
  PurchaseTotal,
  CustomerSort,
} from "./operations-customer-model";
export async function operationsCustomerAccounts(
  query: string,
  page: number,
  sort: CustomerSort = { key: "recent", direction: "desc" },
): Promise<OperationsCustomerPage> {
  const ranked =
    sort.key === "purchased"
      ? await purchaseRanking(query, sort.direction)
      : null;
  const rankIds = ranked ? ranked.ids.slice(page * 25, page * 25 + 26) : null;
  return withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    const pattern = "%" + query.trim().replace(/[\\%_]/g, "\\$&") + "%";
    const [ready] =
      await tx`SELECT to_regclass('gyvft_reward_settings') IS NOT NULL AS ready`;
    const mergedFilter = await mergedAccountFilter(tx);
    const order = {
      recent: "s.created_at",
      name: "lower(COALESCE(NULLIF(s.name,''),s.email))",
      points: "s.sort_points",
      gifts: "s.gifts",
      open: "s.open_requests",
      purchased: "s.sort_rank",
    }[sort.key];
    const direction =
      sort.key === "purchased"
        ? "ASC"
        : sort.direction === "asc"
          ? "ASC"
          : "DESC";
    const rows = await tx`WITH selected AS (
      SELECT a.id,a.email,a.is_active,a.created_at,COALESCE(p.name,'') AS name,g.*,rewards.sort_points,
      array_position(${rankIds}::uuid[],a.id) AS sort_rank FROM gyvft_customer_accounts a
      LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER(WHERE kind='project')::int AS gifts,count(*) FILTER(WHERE stage<10)::int AS open_requests,
        count(*) FILTER(WHERE kind='project' AND stage>=10)::int AS delivered,
        COALESCE(sum(paid_paise) FILTER(WHERE COALESCE(submission_key,'') NOT LIKE 'gyvft-demo-%'),0) AS verified_paid_paise
        FROM customer_projects WHERE customer_account_id=a.id AND is_draft=false
      ) g ON true
      ${tx.unsafe(sort.key === "points" && ready.ready ? rewardAccountAvailableJoin : "LEFT JOIN LATERAL (SELECT 0 AS sort_points) rewards ON true")}
      WHERE (a.email ILIKE ${pattern} OR p.name ILIKE ${pattern}) AND (${rankIds}::uuid[] IS NULL OR a.id=ANY(${rankIds}::uuid[])) ${tx.unsafe(mergedFilter)})
      SELECT * FROM selected s ORDER BY ${tx.unsafe(order + " " + direction)},s.id DESC LIMIT 26 OFFSET ${ranked ? 0 : page * 25}`;
    const selected = rows.slice(0, 25),
      ids = selected.map((r) => String(r.id));
    const [access, wallets, outreach] = await Promise.all([
      intakeAccessFor(ids, tx),
      ready.ready ? rewardPeopleForAccounts(tx, ids) : Promise.resolve([]),
      outreachForAccounts(tx, ids),
    ]);
    return {
      hasMore: rows.length > 25,
      rewardsInstalled: !!ready.ready,
      ...(ranked
        ? {
            purchases: Object.fromEntries(
              ids.map((id) => [id, ranked.totals[id]]),
            ),
          }
        : {}),
      customers: selected.map((row) => {
        const account = access.find((a) => a.account_id === row.id),
          matched = wallets.filter((w) => w.accountId === row.id && w.walletId);
        return {
          id: String(row.id),
          email: String(row.email),
          name: String(row.name),
          is_active: !!row.is_active,
          gifts: Number(row.gifts),
          open_requests: Number(row.open_requests),
          delivered: Number(row.delivered),
          verified_paid_paise: Number(row.verified_paid_paise),
          setup_pending: !!account?.setup_pending,
          setup_email_state: account?.setup_email_state || null,
          setup_email_request_id: account?.setup_email_request_id || null,
          setup_email_sent_at: account?.setup_email_sent_at
            ? new Date(account.setup_email_sent_at).toISOString()
            : null,
          whatsapp_introduction_sent_at:
            outreach.find(
              (r) => r.accountId === row.id && r.kind === "introduction",
            )?.markedAt || null,
          whatsapp_signup_sent_at:
            outreach.find((r) => r.accountId === row.id && r.kind === "signup")
              ?.markedAt || null,
          wallets: matched.length,
          rewards_available: matched.reduce(
            (s, w) => s + w.balances.available,
            0,
          ),
          rewards_pending: matched.reduce((s, w) => s + w.balances.pending, 0),
          rewards_reserved: matched.reduce(
            (s, w) => s + w.balances.reserved,
            0,
          ),
          reward_update_due: matched.some((w) => w.balances.updateDue),
          reward_target:
            matched.length === 1
              ? matched[0].target
              : !matched.length
                ? { kind: "account" as const, id: String(row.id) }
                : null,
        };
      }),
    };
  });
}
export const CUSTOMER_PURCHASES = `query GYVFTOperationsCustomerPurchases($ids:[ID!]!) {
  nodes(ids:$ids) { __typename ... on Customer { id displayName amountSpent { amount currencyCode } numberOfOrders defaultPhoneNumber { phoneNumber } defaultAddress { firstName lastName phone countryCodeV2 } } }
}`;
export const CUSTOMER_PURCHASES_EMAIL = `query GYVFTOperationsCustomerPurchasesEmail($query:String!,$after:String) {
  customers(first:100,query:$query,after:$after) { pageInfo { hasNextPage endCursor }
    nodes { id displayName defaultEmailAddress { emailAddress } amountSpent { amount currencyCode } numberOfOrders defaultPhoneNumber { phoneNumber } defaultAddress { firstName lastName phone countryCodeV2 } } }
}`;
type PurchaseNode = {
  id: string;
  amountSpent: { amount: string; currencyCode: string };
  numberOfOrders: string;
  defaultEmailAddress?: { emailAddress: string } | null;
  defaultPhoneNumber?: { phoneNumber: string } | null;
  displayName?: string;
  defaultAddress?: {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    countryCodeV2: string | null;
  } | null;
  __typename?: string;
};
function customerPhone(node: PurchaseNode | undefined) {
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
export async function operationsCustomerPurchases(
  accountIds: string[],
): Promise<Record<string, PurchaseTotal>> {
  // Resolve only the requested visible accounts. Loading purchase totals never creates a Shopify customer.
  const accounts = await withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    const rows =
      await tx`SELECT a.id,a.email,to_jsonb(a)->>'shopify_customer_id' AS shopify_customer_id FROM gyvft_customer_accounts a WHERE a.id=ANY(${accountIds}::uuid[])`;
    const [ready] =
      await tx`SELECT to_regclass('gyvft_reward_settings') IS NOT NULL AS ready`;
    const wallets = ready.ready
      ? await tx`SELECT customer_id,account_id,email FROM gyvft_reward_wallets WHERE account_id=ANY(${accountIds}::uuid[]) OR (account_id IS NULL AND email=ANY(${rows.map((r) => String(r.email))}::text[]))`
      : [];
    return rows.map((row) => ({
      id: String(row.id),
      email: String(row.email),
      ids: [
        ...new Set([
          ...(row.shopify_customer_id ? [String(row.shopify_customer_id)] : []),
          ...wallets
            .filter(
              (w) =>
                w.account_id === row.id ||
                (!w.account_id && w.email === row.email),
            )
            .map((w) => String(w.customer_id)),
        ]),
      ],
    }));
  });
  if (accounts.length !== new Set(accountIds).size)
    throw new AppError("NOT_FOUND", "A customer changed. Refresh the table.");
  const liveAccounts = accounts.filter((account) => !isDemoAccount(account.id));
  const ids = [...new Set(liveAccounts.flatMap((a) => a.ids))];
  if (
    ids.length > 100 ||
    ids.some((id) => !/^gid:\/\/shopify\/Customer\/\d+$/.test(id))
  )
    throw new AppError(
      "CONFLICT",
      "Shopify customer links need review before purchase totals can be shown.",
    );
  const nodes = new Map<string, PurchaseNode>();
  try {
    if (ids.length) {
      const result = await shopifyRequest<{ nodes: (PurchaseNode | null)[] }>(
        CUSTOMER_PURCHASES,
        { ids },
      );
      for (const node of result.nodes) {
        if (node?.__typename === "Customer" && ids.includes(node.id))
          nodes.set(node.id, node);
      }
    }
    const unmatched = liveAccounts.filter((a) => !a.ids.length);
    if (unmatched.length) {
      const emails = new Set(unmatched.map((a) => a.email));
      const query = unmatched
        .map((a) => `email:${JSON.stringify(a.email)}`)
        .join(" OR ");
      let after: string | null = null,
        complete = false;
      for (let i = 0; i < 3; i++) {
        const result: {
          customers: {
            nodes: PurchaseNode[];
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
          };
        } = await shopifyRequest(CUSTOMER_PURCHASES_EMAIL, { query, after });
        for (const node of result.customers.nodes) {
          const email = node.defaultEmailAddress?.emailAddress.toLowerCase();
          if (email && emails.has(email)) {
            nodes.set(node.id, node);
            unmatched
              .filter((a) => a.email === email)
              .forEach((a) => {
                if (!a.ids.includes(node.id)) a.ids.push(node.id);
              });
          }
        }
        if (!result.customers.pageInfo.hasNextPage) {
          complete = true;
          break;
        }
        const cursor = result.customers.pageInfo.endCursor;
        if (!cursor || cursor === after) break;
        after = cursor;
      }
      if (!complete) throw Error("Incomplete customer search");
    }
    return Object.fromEntries(
      accounts.map((account) => {
        if (isDemoAccount(account.id))
          return [
            account.id,
            {
              state: "sample" as const,
              amountPaise: null,
              orders: null,
              currency: null,
            },
          ];
        const matched = account.ids.map((id) => nodes.get(id));
        // Prefer the primary contact; an own-name default address can supply a fallback.
        // Conflicting customer records need an operator to choose the correct number.
        const phones = new Set<string>();
        let invalidPhone = false;
        for (const node of matched) {
          try {
            const phone = customerPhone(node);
            if (phone) phones.add(phone);
          } catch {
            invalidPhone = true;
          }
        }
        const phone =
          !invalidPhone && matched.every(Boolean) && phones.size === 1
            ? "+" + [...phones][0]
            : null;
        let value: PurchaseTotal = {
          state: "unavailable",
          amountPaise: null,
          orders: null,
          currency: null,
          phone,
        };
        if (
          matched.length > 0 &&
          matched.every((n): n is PurchaseNode => !!n) &&
          new Set(matched.map((n) => n.amountSpent.currencyCode)).size <= 1
        ) {
          const amount = matched.reduce(
              (s, n) => s + paise(n.amountSpent.amount),
              0,
            ),
            orders = matched.reduce((s, n) => s + Number(n.numberOfOrders), 0);
          if (Number.isSafeInteger(amount) && Number.isSafeInteger(orders))
            value = {
              state: "confirmed",
              amountPaise: amount,
              orders,
              currency: matched[0]?.amountSpent.currencyCode || "INR",
              phone,
            };
        }
        return [account.id, value];
      }),
    );
  } catch {
    throw new AppError(
      "INTEGRATION_ERROR",
      "Aarla purchase totals could not be confirmed. Customer and reward records are still available.",
    );
  }
}

export async function operationsCustomerGifts(accountId: string, page: number) {
  return withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    const rows =
      await tx`SELECT id,title,stage,kind FROM customer_projects WHERE customer_account_id=${accountId}::uuid AND is_draft=false ORDER BY created_at DESC,id DESC LIMIT 26 OFFSET ${page * 25}`;
    return {
      gifts: rows.slice(0, 25).map((r) => ({
        id: String(r.id),
        title: String(r.title),
        stage: Number(r.stage),
        kind: String(r.kind),
      })),
      hasMore: rows.length > 25,
    };
  });
}

async function purchaseRanking(
  query: string,
  direction: CustomerSort["direction"],
) {
  const ids = await withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    const pattern = "%" + query.trim().replace(/[\\%_]/g, "\\$&") + "%";
    const mergedFilter = await mergedAccountFilter(tx);
    const rows =
      await tx`SELECT a.id FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id WHERE (a.email ILIKE ${pattern} OR p.name ILIKE ${pattern}) ${tx.unsafe(mergedFilter)} ORDER BY a.id LIMIT 1001`;
    if (rows.length > 1000)
      throw new AppError(
        "CONFLICT",
        "Narrow your search before sorting purchases.",
      );
    return rows.map((r) => String(r.id));
  });
  // Explicit purchase sorting alone reads the matching lifetime totals. Never
  // hold the database transaction over Shopify calls or fan out unbounded work.
  const groups: string[][] = [];
  for (let n = 0; n < ids.length; n += 25) groups.push(ids.slice(n, n + 25));
  const totals: Record<string, PurchaseTotal> = {};
  let next = 0,
    stopped = false;
  const deadline = Date.now() + 35000;
  const worker = async () => {
    while (next < groups.length && !stopped) {
      if (Date.now() > deadline)
        throw new AppError(
          "CONFLICT",
          "The purchase sort took too long. Narrow your search and retry.",
        );
      const group = groups[next++];
      try {
        Object.assign(totals, await operationsCustomerPurchases(group));
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  const results = await Promise.allSettled([worker(), worker()]);
  for (const r of results) if (r.status === "rejected") throw r.reason;
  ids.sort((a, b) => {
    const x = totals[a],
      y = totals[b],
      knownX = x?.state === "confirmed",
      knownY = y?.state === "confirmed";
    if (knownX !== knownY) return knownX ? -1 : 1;
    if (knownX && knownY) {
      const currency = (x.currency || "INR").localeCompare(y.currency || "INR");
      if (currency) return currency;
      const difference =
        (x.amountPaise! - y.amountPaise!) * (direction === "asc" ? 1 : -1);
      if (difference) return difference;
    }
    return b.localeCompare(a);
  });
  return { ids, totals };
}
