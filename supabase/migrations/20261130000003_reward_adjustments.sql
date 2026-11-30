-- Audited manual points. Existing earned, spent, held and expired balances are preserved.
ALTER TABLE gyvft_reward_lots ADD COLUMN IF NOT EXISTS removed integer NOT NULL DEFAULT 0 CHECK(removed>=0);
CREATE TABLE IF NOT EXISTS gyvft_reward_adjustments (
 id uuid PRIMARY KEY,
 customer_id text NOT NULL REFERENCES gyvft_reward_wallets(customer_id),
 points integer NOT NULL CHECK(points<>0),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 payload_hash text NOT NULL,
 before_available integer NOT NULL CHECK(before_available>=0),
 after_available integer NOT NULL CHECK(after_available>=0),
 allocations jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(allocations)='array'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gyvft_reward_adjustments_customer ON gyvft_reward_adjustments(customer_id,created_at DESC);
ALTER TABLE gyvft_reward_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gyvft_reward_adjustments FROM anon,authenticated;
