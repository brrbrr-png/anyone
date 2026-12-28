-- Phone alerts.

-- One row per phone that allowed alerts.
CREATE TABLE push_subscriptions (
  endpoint  TEXT PRIMARY KEY,
  user_id   INT NOT NULL REFERENCES users,
  keys      JSONB NOT NULL
);

CREATE INDEX push_by_user ON push_subscriptions (user_id);

-- Events double as the to-do list for alerts. An event is saved together with the change it describes,
-- so there is never an alert for something that didn't happen.
ALTER TABLE events ADD COLUMN alerted BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX events_to_alert ON events (id) WHERE NOT alerted;

-- One row for every alert to every phone.
--   pending -> sent
--   pending -> dropped   no longer useful, or the phone turned alerts off
--   pending -> failed    we tried 4 times
CREATE TABLE deliveries (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id     INT NOT NULL REFERENCES events,
  user_id      INT NOT NULL REFERENCES users,
  endpoint     TEXT NOT NULL,
  message      JSONB NOT NULL,
  question     INT REFERENCES asks,  -- set when it asks for an answer, so we don't send it once it's sorted
  state        TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sent', 'dropped', 'failed')),
  tries        INT NOT NULL DEFAULT 0,
  next_try_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, endpoint)
);

CREATE INDEX deliveries_waiting ON deliveries (next_try_at) WHERE state = 'pending';
CREATE INDEX deliveries_by_phone ON deliveries (endpoint, id);
