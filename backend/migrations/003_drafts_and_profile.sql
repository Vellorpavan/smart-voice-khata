-- 003_drafts_and_profile.sql — server-scoped drafts and user anonymization/deletion

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE TABLE drafts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_id           uuid NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  actor_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind                text NOT NULL CHECK (kind IN ('purchase', 'payment', 'settle_all')),
  revision            integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  base_ledger_version integer NOT NULL CHECK (base_ledger_version >= 0),
  transcript          text,
  payload             jsonb NOT NULL,
  uncertainties       jsonb NOT NULL DEFAULT '[]'::jsonb,
  status              text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'committed', 'cancelled')),
  committed_command_id text,
  expires_at          timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX drafts_ledger_actor_status_idx ON drafts (ledger_id, actor_id, status);
CREATE INDEX drafts_expires_idx ON drafts (expires_at);
