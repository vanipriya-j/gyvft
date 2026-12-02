-- Private campaign records only. Does not enrol customers, send mail or credit points.
CREATE TABLE gyvft_customer_campaigns (
 id uuid PRIMARY KEY,
 name text NOT NULL,
 subject text NOT NULL,
 message text NOT NULL,
 points integer NOT NULL CHECK(points BETWEEN 1 AND 1000),
 audience_cutoff timestamptz NOT NULL,
 scheduled_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'scheduled' CHECK(state IN ('scheduled','running','completed','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 frozen_at timestamptz,
 completed_at timestamptz
);
CREATE TABLE gyvft_campaign_recipients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES gyvft_customer_campaigns(id),
 account_id uuid NOT NULL REFERENCES gyvft_customer_accounts(id),
 recipient text NOT NULL,
 points integer NOT NULL CHECK(points BETWEEN 1 AND 1000),
 allocated_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 customer_id text REFERENCES gyvft_reward_wallets(customer_id),
 credited_at timestamptz,
 skipped_at timestamptz,
 batch_id uuid,
 provider_id text UNIQUE,
 accepted_at timestamptz,
 delivered_at timestamptz,
 opened_at timestamptz,
 clicked_at timestamptz,
 bounced_at timestamptz,
 complained_at timestamptz,
 suppressed_at timestamptz,
 delayed_at timestamptz,
 failed_at timestamptz,
 UNIQUE(campaign_id,account_id)
);
CREATE TABLE gyvft_campaign_mail_batches (
 id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL REFERENCES gyvft_customer_campaigns(id),
 payload jsonb NOT NULL,
 recipient_ids uuid[] NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','accepted','failed','held')),
 attempts integer NOT NULL DEFAULT 0,
 first_attempt_at timestamptz,
 attempted_at timestamptz,
 error_code text
);
CREATE INDEX ON gyvft_customer_campaigns(state,scheduled_at);
CREATE INDEX ON gyvft_campaign_recipients(account_id) WHERE credited_at IS NULL AND skipped_at IS NULL;
CREATE INDEX ON gyvft_campaign_mail_batches(state,attempted_at);
ALTER TABLE gyvft_customer_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyvft_campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyvft_campaign_mail_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gyvft_customer_campaigns,gyvft_campaign_recipients,gyvft_campaign_mail_batches FROM anon,authenticated;
