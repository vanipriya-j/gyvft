-- Separate staff identities; no changes to customer accounts or existing financial data.
CREATE TABLE IF NOT EXISTS gyvft_ops_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 username text NOT NULL UNIQUE CHECK(username=lower(username) AND username ~ '^[a-z][a-z0-9._-]{2,39}$'),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 role text NOT NULL CHECK(role IN ('owner','operator')),
 password_hash text, is_active boolean NOT NULL DEFAULT true,
 auth_version integer NOT NULL DEFAULT 1,
 failed_attempts integer NOT NULL DEFAULT 0, locked_until timestamptz,
 last_login_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gyvft_ops_sessions (
 token_hash text PRIMARY KEY CHECK(length(token_hash)=64),
 user_id uuid NOT NULL REFERENCES gyvft_ops_users(id),
 auth_version integer NOT NULL,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gyvft_ops_sessions_user ON gyvft_ops_sessions(user_id);
CREATE TABLE IF NOT EXISTS gyvft_ops_tokens (
 token_hash text PRIMARY KEY CHECK(length(token_hash)=64),
 user_id uuid NOT NULL REFERENCES gyvft_ops_users(id),
 auth_version integer NOT NULL, expires_at timestamptz NOT NULL,
 used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gyvft_ops_tokens_user ON gyvft_ops_tokens(user_id);
CREATE TABLE IF NOT EXISTS gyvft_ops_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid REFERENCES gyvft_ops_users(id),
 actor_type text NOT NULL CHECK(actor_type IN ('user','recovery','anonymous')),
 actor_username text NOT NULL, actor_name text NOT NULL,
 area text NOT NULL CHECK(length(area)<=40),
 operation text NOT NULL CHECK(length(operation)<=80),
 targets jsonb NOT NULL DEFAULT '{}', summary jsonb NOT NULL DEFAULT '{}',
 outcome text NOT NULL CHECK(outcome IN ('started','completed','rejected','unconfirmed')),
 http_status integer, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS gyvft_ops_audit_recent ON gyvft_ops_audit(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS gyvft_ops_audit_user ON gyvft_ops_audit(user_id,created_at DESC,id DESC);
ALTER TABLE gyvft_ops_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyvft_ops_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyvft_ops_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyvft_ops_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gyvft_ops_users,gyvft_ops_sessions,gyvft_ops_tokens,gyvft_ops_audit FROM anon,authenticated;
