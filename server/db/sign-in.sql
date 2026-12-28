-- Signing in with a code sent to a college email.

-- One live code per email. Only a scrambled version is stored.
CREATE TABLE login_codes (
  email       TEXT PRIMARY KEY,
  code_hash   TEXT NOT NULL,
  tries       INT NOT NULL DEFAULT 0,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A signed-in phone. The token itself stays on the phone, and only its fingerprint is stored,
-- so a leaked database can't be used to sign in as someone.
CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users,
  expires_at  TIMESTAMPTZ NOT NULL
);
