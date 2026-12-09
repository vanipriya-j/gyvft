-- Owner-authorised client import and delivery-based holds. Existing credits keep their old clock.
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS client_import_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS business_hold_paise bigint NOT NULL DEFAULT 2500000 CHECK(business_hold_paise>=0);
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS client_scan_cursor text;
ALTER TABLE gyvft_reward_settings ADD COLUMN IF NOT EXISTS client_scan_completed_at timestamptz;
ALTER TABLE gyvft_reward_orders ADD COLUMN IF NOT EXISTS hold_basis text NOT NULL DEFAULT 'payment' CHECK(hold_basis IN ('payment','delivery'));
ALTER TABLE gyvft_reward_orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE gyvft_reward_orders ADD COLUMN IF NOT EXISTS delivery_source text;
ALTER TABLE gyvft_reward_orders ADD COLUMN IF NOT EXISTS delivery_checked_at timestamptz;
CREATE INDEX IF NOT EXISTS gyvft_reward_delivery_check ON gyvft_reward_orders(delivery_checked_at NULLS FIRST,id) WHERE hold_basis='delivery' AND authorised;
CREATE TABLE IF NOT EXISTS gyvft_customer_rollout (
 customer_id text PRIMARY KEY CHECK(customer_id ~ '^gid://shopify/Customer/[0-9]+$'),
 name text NOT NULL,email text NOT NULL DEFAULT '',phone text,
 flags text[] NOT NULL DEFAULT '{}', source jsonb NOT NULL, source_hash text NOT NULL,
 state text NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','running','imported','held','error')),
 attempt_id uuid NOT NULL DEFAULT gen_random_uuid(), lease_until timestamptz,
 account_id uuid REFERENCES gyvft_customer_accounts(id), result jsonb,
 last_error text, seen_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS gyvft_customer_rollout_queue ON gyvft_customer_rollout(state,lease_until,customer_id);
ALTER TABLE gyvft_customer_rollout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gyvft_customer_rollout FROM anon,authenticated;
