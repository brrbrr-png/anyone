-- What a person adds to a request or an item: a description, a model, and a meeting place.
-- Everything here can run again on a database that already has it, so an older database gets it when the server starts.

ALTER TABLE item_types ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT 'room';
ALTER TABLE item_types ADD COLUMN IF NOT EXISTS models TEXT[] NOT NULL DEFAULT '{}';  -- the usual choices. Empty means that any one will do

ALTER TABLE item_types ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'same', 'women'));  -- see item-types.js

ALTER TABLE users ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('female', 'male'));  -- asked when they sign up. NULL only in accounts from before that
ALTER TABLE users ADD COLUMN IF NOT EXISTS spots TEXT[] NOT NULL DEFAULT '{}';  -- where they spend most of their time, at most 3

ALTER TABLE items ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 80);  -- the borrower sees it after the yes
ALTER TABLE items ADD COLUMN IF NOT EXISTS giveaway BOOLEAN NOT NULL DEFAULT false;  -- the owner lets people keep it, so nothing comes back

ALTER TABLE asks ADD COLUMN IF NOT EXISTS model TEXT;  -- NULL means any model
ALTER TABLE asks ADD COLUMN IF NOT EXISTS note  TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 80);  -- everyone who is asked sees it
ALTER TABLE asks ADD COLUMN IF NOT EXISTS place TEXT NOT NULL DEFAULT '';

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS note  TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 80);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place TEXT NOT NULL DEFAULT '';
-- The borrower says that they gave it back. The owner has a day to disagree.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS claimed_back_at TIMESTAMPTZ;
-- A lost item stops its borrower from borrowing until an admin allows it again.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS forgiven BOOLEAN NOT NULL DEFAULT false;

-- A request that nobody accepted stays open, but quiet: nobody is alerted twice, and a late yes is an offer.
--   quiet_since   the first search ended. NULL while we still ask group after group
--   quiet_until   then we ask the borrower "do you still need it?" (still_asked)
ALTER TABLE asks ADD COLUMN IF NOT EXISTS quiet_since TIMESTAMPTZ;
ALTER TABLE asks ADD COLUMN IF NOT EXISTS quiet_until TIMESTAMPTZ;
ALTER TABLE asks ADD COLUMN IF NOT EXISTS still_asked BOOLEAN NOT NULL DEFAULT false;
--   offered   said yes late, or saw it in the open requests, and waits for the borrower
--   refused   the borrower did not take the offer
ALTER TABLE pings DROP CONSTRAINT IF EXISTS pings_status_check;
ALTER TABLE pings ADD CONSTRAINT pings_status_check CHECK (status IN ('waiting', 'yes', 'no', 'too_late', 'cleared', 'ignored', 'offered', 'refused'));
ALTER TABLE pings ADD COLUMN IF NOT EXISTS volunteer BOOLEAN NOT NULL DEFAULT false;  -- we did not ask them. They saw it in the open requests
ALTER TABLE pings ADD COLUMN IF NOT EXISTS offer_at TIMESTAMPTZ;  -- when the offer was made, or when it ended
ALTER TABLE pings ADD COLUMN IF NOT EXISTS place TEXT;            -- where the helper wants to meet

-- One person asks to meet somewhere else. The old place stays until the other person agrees.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS new_place TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS new_place_by INT REFERENCES users;
CREATE INDEX IF NOT EXISTS events_by_booking ON events (booking_id, what);

-- Where people live, such as "Block 14". An admin keeps the list. Living outside the campus means no area.
CREATE TABLE IF NOT EXISTS areas (
  id        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  block_id  INT NOT NULL REFERENCES blocks,
  name      TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40)
);
CREATE UNIQUE INDEX IF NOT EXISTS areas_by_name ON areas (block_id, lower(name));
ALTER TABLE areas    ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('female', 'male'));  -- who can live there. NULL means everyone
ALTER TABLE users    ADD COLUMN IF NOT EXISTS area_id INT REFERENCES areas;
ALTER TABLE asks     ADD COLUMN IF NOT EXISTS area_id INT REFERENCES areas;  -- look only here. NULL means the full campus
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS area_id INT REFERENCES areas;

-- Who was at a place a short time ago (see startRound).
CREATE INDEX IF NOT EXISTS asks_by_time ON asks (created_at);
CREATE INDEX IF NOT EXISTS handovers_by_time ON events (at) WHERE what IN ('out', 'returned');

-- Nobody typed the code in time, so we ask both people "did you hand it over?" before we free the item.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS handover_asked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS owner_gave BOOLEAN;    -- NULL means no answer yet
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS borrower_got BOOLEAN;

-- Passwords have their own table, so a query that reads people never brings one along. See passwords.js.
CREATE TABLE IF NOT EXISTS passwords (
  user_id  INT PRIMARY KEY REFERENCES users,
  hash     TEXT NOT NULL
);
-- Wrong passwords for each email, also for an email without an account. After 15 minutes the row goes away.
CREATE TABLE IF NOT EXISTS password_tries (
  email  TEXT PRIMARY KEY,
  tries  INT NOT NULL DEFAULT 1,
  since  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Items that a campus added itself have a block. The others are for everyone.
ALTER TABLE item_types ADD COLUMN IF NOT EXISTS block_id INT REFERENCES blocks;
ALTER TABLE item_types DROP CONSTRAINT IF EXISTS item_types_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS item_types_for_all ON item_types (name) WHERE block_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS item_types_of_block ON item_types (block_id, lower(name)) WHERE block_id IS NOT NULL;

-- A student misses an item in the list. An admin adds it, or not.
CREATE TABLE IF NOT EXISTS suggestions (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users,
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 40),
  group_name  TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'added', 'refused')),
  type_id     INT REFERENCES item_types,  -- when it was added
  handled_by  INT REFERENCES users,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS suggestions_open ON suggestions (user_id) WHERE status = 'open';
