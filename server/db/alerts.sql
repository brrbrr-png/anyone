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
