-- 002_login_codes.sql — one-time browser→app handoff codes for OAuth sign-in
--
-- Rationale: after the Google callback we must not put access/refresh tokens in
-- a URL (they land in browser history, referrer headers and server logs).
-- Instead the callback redirects with a short-lived, single-use opaque code that
-- the client exchanges over POST for real tokens.

CREATE TABLE login_codes (
  code_hash   text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX login_codes_expiry_idx ON login_codes (expires_at);

-- oauth_states already exists from 001; index its expiry so the opportunistic
-- sweep in /auth/google/start stays cheap.
CREATE INDEX IF NOT EXISTS oauth_states_expiry_idx ON oauth_states (expires_at);
