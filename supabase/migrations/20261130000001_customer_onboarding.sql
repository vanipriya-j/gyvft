-- Additive only. No existing customer, credential, gift or rewards records are changed.
CREATE TABLE IF NOT EXISTS gyvft_customer_onboarding (
  account_id uuid PRIMARY KEY REFERENCES gyvft_customer_accounts(id),
  source text NOT NULL CHECK(source IN ('signup','invitation')),
  ready_at timestamptz NOT NULL DEFAULT now(),
  first_login_at timestamptz,
  first_action_at timestamptz,
  first_action text CHECK(first_action IN ('gift-enquiry','aarla-shop','rewards-connected'))
);
CREATE TABLE IF NOT EXISTS gyvft_customer_mail (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES gyvft_customer_accounts(id),
  recipient text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('invitation','aarla-welcome','gyvft-welcome')),
  subject text NOT NULL,
  body_text text,
  body_html text,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','accepted','failed','held')),
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  first_attempt_at timestamptz,
  attempted_at timestamptz,
  accepted_at timestamptz,
  provider_id text UNIQUE,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  suppressed_at timestamptz,
  delayed_at timestamptz,
  failed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS gyvft_customer_mail_welcome_unique ON gyvft_customer_mail(account_id,kind) WHERE kind <> 'invitation';
CREATE INDEX IF NOT EXISTS gyvft_customer_mail_queue ON gyvft_customer_mail(state,created_at) WHERE kind <> 'invitation';
CREATE INDEX IF NOT EXISTS gyvft_customer_mail_account ON gyvft_customer_mail(account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS gyvft_customer_mail_suppression ON gyvft_customer_mail(recipient) WHERE bounced_at IS NOT NULL OR complained_at IS NOT NULL OR suppressed_at IS NOT NULL;
ALTER TABLE gyvft_customer_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE gyvft_customer_mail ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gyvft_customer_onboarding,gyvft_customer_mail FROM anon,authenticated;
