-- Private connection settings only. No existing customer, gift or reward data changes.
CREATE TABLE IF NOT EXISTS gyvft_email_report_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  payload text,
  connected boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 0,
  lease_id uuid,
  lease_until timestamptz,
  checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE gyvft_email_report_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gyvft_email_report_settings FROM anon,authenticated;
