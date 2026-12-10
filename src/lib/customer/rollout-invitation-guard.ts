import "server-only";
import type { Sql } from "postgres";
export class AutomaticInvitationSkipped extends Error {}
export async function rolloutInvitationsReady(tx: Sql) {
  const [r] =
    await tx`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('gyvft_customer_rollout') AND attname='invite_id' AND NOT attisdropped) AS ready`;
  return !!r.ready;
}
export async function guardAutomaticInvitation(
  tx: Sql,
  accountId: string,
  id: string,
  recipient: string,
) {
  const [s] =
    await tx`SELECT invite_enabled FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
  const [r] =
    await tx`SELECT * FROM gyvft_customer_rollout WHERE invite_id=${id}::uuid FOR UPDATE`;
  if (!s?.invite_enabled)
    throw new AutomaticInvitationSkipped(
      "Automation paused before this invitation was sent.",
    );
  if (
    !r ||
    r.account_id !== accountId ||
    r.email !== recipient ||
    r.state !== "imported" ||
    r.invite_state !== "sending" ||
    new Date(r.invite_lease_until).getTime() <= Date.now()
  )
    throw new AutomaticInvitationSkipped(
      "The imported customer or invitation claim changed.",
    );
  const [other] =
    await tx`SELECT id FROM gyvft_customer_setup_emails WHERE recipient=${recipient} AND id<>${id}::uuid LIMIT 1`;
  const [tracked] =
    await tx`SELECT id FROM gyvft_customer_mail WHERE recipient=${recipient} AND kind='invitation' AND id<>${id}::uuid LIMIT 1`;
  const [blocked] =
    await tx`SELECT id FROM gyvft_customer_mail WHERE recipient=${recipient} AND (bounced_at IS NOT NULL OR complained_at IS NOT NULL OR suppressed_at IS NOT NULL) LIMIT 1`;
  if (other || tracked)
    throw new AutomaticInvitationSkipped(
      "An invitation already exists for this customer.",
    );
  const [campaigns] =
    await tx`SELECT to_regclass('gyvft_campaign_recipients') IS NOT NULL AS ready`;
  if (campaigns.ready) {
    const [adverse] =
      await tx`SELECT id FROM gyvft_campaign_recipients WHERE recipient=${recipient} AND (bounced_at IS NOT NULL OR complained_at IS NOT NULL OR suppressed_at IS NOT NULL) LIMIT 1`;
    if (adverse)
      throw new AutomaticInvitationSkipped(
        "Email delivery is blocked for this recipient.",
      );
  }
  if (blocked)
    throw new AutomaticInvitationSkipped(
      "Email delivery is blocked for this recipient.",
    );
}
