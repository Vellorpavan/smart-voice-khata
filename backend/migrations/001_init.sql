-- 001_init.sql — Smart Voice Khata core schema (INR, event-sourced ledger)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_provider  text NOT NULL,
  auth_subject   text NOT NULL,
  email          text NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  display_name   text,
  avatar_url     text,
  language       text NOT NULL DEFAULT 'en',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (auth_provider, auth_subject)
);

CREATE TABLE sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE oauth_states (
  state         text PRIMARY KEY,
  code_verifier text NOT NULL,
  redirect_to   text,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE businesses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  display_name  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('owner', 'staff')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, user_id)
);

CREATE TABLE relationships (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_user_id uuid NOT NULL REFERENCES users(id),
  status           text NOT NULL CHECK (status IN ('active', 'revoked')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  revoked_at       timestamptz,
  UNIQUE (business_id, customer_user_id)
);

CREATE TABLE invitations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  token_hash     text NOT NULL UNIQUE,
  intended_email text,
  expires_at     timestamptz NOT NULL,
  consumed_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledgers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relationship_id uuid NOT NULL UNIQUE REFERENCES relationships(id) ON DELETE CASCADE,
  currency        text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  version         integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  balance_paise   bigint NOT NULL DEFAULT 0 CHECK (balance_paise >= 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledger_events (
  id                uuid PRIMARY KEY,
  ledger_id         uuid NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  sequence          integer NOT NULL CHECK (sequence > 0),
  kind              text NOT NULL CHECK (kind IN ('purchase', 'payment', 'reversal')),
  signed_delta_paise bigint NOT NULL,
  effective_at      timestamptz NOT NULL,
  recorded_at       timestamptz NOT NULL,
  actor_id          uuid NOT NULL REFERENCES users(id),
  command_id        text NOT NULL,
  command_hash      text NOT NULL,
  reverses_event_id uuid REFERENCES ledger_events(id),
  reason            text,
  payment_method    text CHECK (payment_method IN ('cash', 'phonepe', 'bank_transfer', 'other')),
  payment_reference text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ledger_id, sequence)
);
CREATE INDEX ledger_events_ledger_seq_idx ON ledger_events (ledger_id, sequence);
CREATE INDEX ledger_events_reverses_idx ON ledger_events (reverses_event_id);
CREATE INDEX ledger_events_command_idx ON ledger_events (ledger_id, command_id);

CREATE TABLE purchase_lines (
  event_id        uuid NOT NULL REFERENCES ledger_events(id) ON DELETE CASCADE,
  line_no         integer NOT NULL CHECK (line_no >= 0),
  description     text NOT NULL,
  quantity_milli  bigint NOT NULL CHECK (quantity_milli > 0),
  unit            text NOT NULL,
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise > 0),
  line_total_paise bigint NOT NULL CHECK (line_total_paise >= 0),
  PRIMARY KEY (event_id, line_no)
);

CREATE TABLE commands (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_id          uuid NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  actor_id           uuid NOT NULL REFERENCES users(id),
  idempotency_key    text NOT NULL,
  payload_hash       text NOT NULL,
  result_event_ids   uuid[] NOT NULL,
  result_balance_paise bigint NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ledger_id, actor_id, idempotency_key)
);

CREATE TABLE outbox (
  id           bigserial PRIMARY KEY,
  ledger_id    uuid NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  sequence     integer NOT NULL,
  event_ids    uuid[] NOT NULL,
  delivered_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ledger_id, sequence)
);
CREATE INDEX outbox_undelivered_idx ON outbox (id) WHERE delivered_at IS NULL;
