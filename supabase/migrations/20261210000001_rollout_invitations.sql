-- Owner-enabled invitation automation. No messages, account changes or point grants during setup.
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS invite_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS invite_daily_limit integer NOT NULL DEFAULT 50 CHECK(invite_daily_limit BETWEEN 1 AND 1000);
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS invite_audience_before timestamptz;
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS invite_audience_limit integer CHECK(invite_audience_limit BETWEEN 1 AND 10000);
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS invite_pause_until timestamptz;
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS invite_last_error text;
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_state text NOT NULL DEFAULT 'not_queued' CHECK(invite_state IN ('not_queued','pending','sending','accepted','skipped','held'));
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_reason text;
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_first_attempt_at timestamptz;
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_attempted_at timestamptz;
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_lease_until timestamptz;
ALTER TABLE gyvft_customer_rollout ADD COLUMN IF NOT EXISTS invite_next_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS gyvft_rollout_invitation_id ON gyvft_customer_rollout(invite_id);
CREATE INDEX IF NOT EXISTS gyvft_rollout_invitation_queue ON gyvft_customer_rollout(invite_state,invite_next_at,customer_id);
