import "server-only";
import { withTransaction } from "@/lib/database/client";
import { mergedAccountFilter } from "@/lib/customer/account-merge-records";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
import { rewardsShopify } from "@/services/shopify/rewards";
import { rewardAccountAvailableJoin } from "./operations-report";
import { pilotStatus, previewPilotCustomer } from "./pilot";
import { rewardConflict } from "./store";
import type { PilotPreview } from "./pilot-model";

export type ZeroCandidate = { accountId: string; name: string; email: string };
export type ZeroReview = ZeroCandidate & {
  preview: PilotPreview | null;
  reasons: string[];
};
// Exact email is post-checked; ambiguous/incomplete results never choose an identity.
export const ZERO_REPAIR_CUSTOMER = `query GYVFTZeroRepairCustomer($query:String!) {
  customers(first:2,query:$query) {
    pageInfo { hasNextPage }
    nodes { id defaultEmailAddress { emailAddress } }
  }
}`;

async function accounts(after: string | null, accountId: string | null) {
  await pilotStatus();
  return withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    return tx`SELECT a.id,a.email,COALESCE(p.name,'') AS name,to_jsonb(a)->>'shopify_customer_id' AS native_id,
      ARRAY(SELECT w.customer_id FROM gyvft_reward_wallets w WHERE w.account_id=a.id OR (w.account_id IS NULL AND w.email=a.email)) AS wallet_ids
      FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
      ${tx.unsafe(rewardAccountAvailableJoin)}
      WHERE a.is_active AND a.id<>ALL(${demoAccountIds}::uuid[]) AND COALESCE(rewards.sort_points,0)=0
      AND (${after}::uuid IS NULL OR a.id>${after}::uuid)
      AND (${accountId}::uuid IS NULL OR a.id=${accountId}::uuid)
      ${tx.unsafe(await mergedAccountFilter(tx))}
      ORDER BY a.id LIMIT 26`;
  });
}
export async function zeroRewardCandidates(after: string | null) {
  const rows = await accounts(after, null);
  return {
    customers: rows
      .slice(0, 25)
      .map((r) => ({
        accountId: String(r.id),
        name: String(r.name),
        email: String(r.email),
      })),
    after: rows.length > 25 ? String(rows[24].id) : null,
  };
}
export async function previewZeroRewardAccount(
  accountId: string,
): Promise<ZeroReview> {
  const [account] = await accounts(null, accountId);
  if (!account)
    throw rewardConflict(
      "This account is inactive, a demo, or no longer has a zero balance. Refresh the repair list.",
    );
  const person = {
    accountId,
    name: String(account.name),
    email: String(account.email),
  };
  const ids = [
    ...new Set<string>([
      ...(account.native_id ? [String(account.native_id)] : []),
      ...account.wallet_ids.map(String),
    ]),
  ];
  if (ids.length > 1)
    throw rewardConflict(
      "Conflicting Aarla identities require account reconciliation before reward repair.",
    );
  let id = ids[0];
  if (!id) {
    const result = await rewardsShopify<{
      customers: {
        pageInfo: { hasNextPage: boolean };
        nodes: {
          id: string;
          defaultEmailAddress: { emailAddress: string } | null;
        }[];
      };
    }>(ZERO_REPAIR_CUSTOMER, {
      query: `email:${JSON.stringify(person.email)}`,
    });
    const matches = result.customers.nodes.filter(
      (n) =>
        n.defaultEmailAddress?.emailAddress.trim().toLowerCase() ===
        person.email,
    );
    if (result.customers.pageInfo.hasNextPage || matches.length > 1)
      throw rewardConflict(
        "Aarla customer matching is ambiguous or incomplete. No rewards were changed.",
      );
    if (!matches.length)
      return {
        ...person,
        preview: null,
        reasons: [
          "No Aarla customer matches this account’s email. No order earnings can be verified.",
        ],
      };
    id = matches[0].id;
  }
  const preview = await previewPilotCustomer(
    {
      shopifyCustomerId: id,
      email: person.email,
      name: person.name || person.email,
    },
    accountId,
  );
  return { ...person, preview, reasons: preview.repair!.reasons };
}
