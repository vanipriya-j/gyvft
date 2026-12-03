import "server-only";
import { createHash } from "node:crypto";
import { rewardsShopify } from "@/services/shopify/rewards";
import { pilotCustomerSchema, type PilotCustomer } from "./pilot-model";
import { rewardConflict } from "./store";

export const preparedPilotBatch = {
  id: "outreach-next-50-2026-12-03",
  total: 50,
} as const;
// Only one-way selection digests belong in this public repository. Names, contacts,
// raw customer IDs and the original roster are never bundled with the application.
export const preparedPilotSelection: readonly string[] = [
  "110c37dd12c6bd2d1e34e3fb90c0b0380cbe7ed9b6d0df249257c4d5c7a01aac",
  "0259313891288b4ef91fde70bc673d66c5037d234ae22abb24f71f1e876e13e4",
  "0999dd82a8c18c9fe391ffde8f3bc52bd031d2705643a223d673fc12a51c11ff",
  "5c927303dde2f52e5f6264ed2a94327b41fdd0d5c58f79610a4790abff2cd433",
  "7c2ac96df82690e120e4c193870ce288ea0ec6028d5b481a5f5feb867a91dd0a",
  "45b192de95578a3111794f3c5d30540452738322bc2d3413ec9b95f88216b6f0",
  "9ec2e864203576a5b18697828e4e1799d0badee816db22ed69977eeb95245a4d",
  "dd58c01f799f35f01e938b64b67daee24b6ab856be1c9808f4039bc48477b98c",
  "7d0e245a697d4e8295a62c5633f314524a55a3bf22dda9b06e2a49552c6e34f6",
  "5195c35c279f5036e95ce34dc171ead9bf6bb8f2d994f3f7d9eaa21fa0b6dee4",
  "1bb1f1737bb9da0d7e7ba63fb2be1ebfc6f6eaba06523973e1ad3b9cbb156a1a",
  "aa8e7408b7c3159695a686e23a4a6e7696a99315d17aff6e198a9940c53fdfcd",
  "ce1734b9fd6c355c91e67be94b6031df330f09e8687d384dc6a4c6b44c47a385",
  "05d76ba8482b340605a654db9c80bfd0786893c67b45e697a192062e969b372a",
  "b6add0c9bede39864bf29a2372d8b59e258a068c7141241655fb93b145b2deb4",
  "efb979d27c64fa12e142c48cb7bbb1f3b3000938bb598938e84aa41692376936",
  "5b7eadfcabad3e43b0aad1888b794be0cbb83a52621e934bcc1664a05f531367",
  "d3126bc89603b647320e5cdadab1d1a188c7f2146e1874bb4bc8885b955dc757",
  "eac181b5e6f7075af21b7232dcf5d7dbe8ddaef813553d7a96c2904991fe7efe",
  "05891d5e0d0a6a0d740c735e24f05b8db4ba0e785cd0734cda32d09e351ce2b8",
  "34bfa41f46f4a6b05b3bd624fbdc3177b11e87fa9d8e824e70e352952d64d52c",
  "67009f75b1a6e412f19100b9db96196839f1f0abe6ce36448cbb9c6328c8560b",
  "215898c9ecc52093ff0938050d018567341e20ef21fdc5bfc50a7ccf72c430e6",
  "4155c42446cb5cef22e1c147bbb6f22df079d3e4f31cd616bb1c517829ef0972",
  "ffafa0dd9d7a959a04973c3c115b8c797fc0419cdeb843d755016eef386387c8",
  "73f6316009b1c5ae96540055ad5eba209c2ebb99d123a3a30bac6711e0ed0acf",
  "838d5782ccb69c98831c439625ed27c11a9343ec2db3b007020502cddb3edc33",
  "3e7336fa0ce2ac2d9af1573ed35d54eb1037520cc1bdb0f366d1f98c68a58a5f",
  "9dd0edb4101f8ae15ba25a8973bf38ebd70ba06c1b932b298ab28d6ff242a67b",
  "a5f011b23c330898822bda023836183fbca78da21102fd8ac825231ba147f644",
  "9c8498aa5e2119100497bb8900e2c84c92f366257aac4ba19797fb5fc48827d6",
  "69368129c9dcc7f2c29a7c5dee2f4bdef37ea4c3ff5775505b9a10ea65084856",
  "836f14ce6e1fa140ac28a4626f36dd21786f4eb0c6a5930e15c05139e6b0ef8e",
  "482ddfd39f791b29832f6a0fe46f62947a71b367c526f2dbb81175f8b8ffb967",
  "4b775fa1921aa8d7707490d32e6bfd6980e6ca5f2947a34ea1f14e39949b19e7",
  "3d5a7e6c1719e572b81593859d5f25c80e1c295fb21e0b2ceb3651da82e95fab",
  "d1487eef2e7e5dd690e5de05ba5c357705cb809e76b3b8664c2dace32b011426",
  "9e3825eb8ad1efc983ded12e297572e37b924bffac73485643a3011d04590e7d",
  "33d2d1c2746b8f96dcef190acd540b9d94c40277a0f9e3bd3e25bef5645154e2",
  "37d4f7175172cbba2541d9c97c97a01f23fbc55d31cba68f8ca7bfa11202d131",
  "277d058ef71dd7cb7c7dbf0304495cef1ee090271dac2370d2156f9cfff20756",
  "2b5437ed8f609363acc61d1777078e947260273ab20737158dfc2a1ffcf05dee",
  "78d9434d0daf89579f8f0fdfcfed28166e693bed3f7c8a32824cf863358a12fa",
  "922302d035a9fd492011499a6dc834aea2e672c55e6586a49d3e48ed04e3f9d9",
  "a683c3d7ccec032d75666da45ab8b4323faf6d0cb5b588afd6f0ebf34227f129",
  "0aa6383fe0f1427aab38b3a117a4f0768090e5e81e554342e05e420ea2992c9e",
  "ca21f25d93b51750a2707349da994af5398f937f0d36d8646eb6cbee6353e497",
  "3b0f98f03e87b31bffe0747e7d6a22adfab5bac04bd03e309476f665a6d6ec27",
  "a833a230611d7b44c41a4845f9db296eefbe4190bb61ea01fa4cf9a0b7cea55c",
  "49d93c57104fe7f10cdda0d3684a21b17a237fe9111639dcdd162c7986f4114c",
];
export const pilotSelectionDigest = (id: string) =>
  createHash("sha256")
    .update("gyvft-outreach-next-50-2026-12-03:" + id)
    .digest("hex");
export const PREPARED_CUSTOMER_IDS = `query GYVFTPreparedPilotIds($after:String) {
  customers(first:100,after:$after,sortKey:ID) {
    pageInfo { hasNextPage endCursor } nodes { id }
  }
}`;
export const PREPARED_CUSTOMER_DETAILS = `query GYVFTPreparedPilotDetails($ids:[ID!]!) {
  nodes(ids:$ids) { __typename ... on Customer { id displayName defaultEmailAddress { emailAddress validFormat marketingState } numberOfOrders } }
}`;
type CustomerNode = {
  __typename: string;
  id: string;
  displayName: string;
  defaultEmailAddress: {
    emailAddress: string;
    validFormat: boolean;
    marketingState: string;
  } | null;
  numberOfOrders: string;
};

/** Read-only, one bounded page per request. The API checks the existing operator secret first. */
export async function readPreparedPilotPage(
  after: string | null,
  selection = preparedPilotSelection,
) {
  const index = new Map(selection.map((digest, rank) => [digest, rank + 1]));
  const result = await rewardsShopify<{
    customers: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: { id: string }[];
    };
  }>(PREPARED_CUSTOMER_IDS, { after });
  const ids = result.customers.nodes
    .map((node) => node.id)
    .filter((id) => index.has(pilotSelectionDigest(id)));
  if (new Set(ids).size !== ids.length)
    throw rewardConflict(
      "Prepared batch lookup returned repeated customers. Retry the check.",
    );
  const matches: { rank: number; customer: PilotCustomer }[] = [];
  if (ids.length) {
    const details = await rewardsShopify<{ nodes: (CustomerNode | null)[] }>(
      PREPARED_CUSTOMER_DETAILS,
      { ids },
    );
    const seen = new Set<string>();
    for (const node of details.nodes) {
      if (
        !node ||
        node.__typename !== "Customer" ||
        !ids.includes(node.id) ||
        seen.has(node.id)
      )
        throw rewardConflict(
          "A prepared customer changed or is no longer available in Shopify. Nothing was saved.",
        );
      seen.add(node.id);
      const parsed = pilotCustomerSchema.safeParse({
        shopifyCustomerId: node.id,
        email: node.defaultEmailAddress?.emailAddress,
        name: node.displayName,
        sourceOrderCount: Number(node.numberOfOrders),
      });
      if (!parsed.success)
        throw rewardConflict(
          "A prepared customer needs a valid name and email in Shopify before this import. Nothing was saved.",
        );
      if (
        !node.defaultEmailAddress?.validFormat ||
        node.defaultEmailAddress.marketingState !== "SUBSCRIBED" ||
        Number(node.numberOfOrders) < 1
      )
        throw rewardConflict(
          "A prepared customer’s email preference or purchase history changed. Nothing was saved; review this batch before outreach.",
        );
      matches.push({
        rank: index.get(pilotSelectionDigest(node.id))!,
        customer: parsed.data,
      });
    }
    if (seen.size !== ids.length)
      throw rewardConflict(
        "Shopify did not return every selected customer. Retry the check.",
      );
  }
  const more = result.customers.pageInfo.hasNextPage;
  const cursor = result.customers.pageInfo.endCursor;
  if (more && (!cursor || cursor === after))
    throw rewardConflict(
      "Prepared customer lookup could not advance. Retry the check.",
    );
  return {
    batchId: preparedPilotBatch.id,
    total: selection.length,
    matches,
    more,
    after: more ? cursor : null,
  };
}
