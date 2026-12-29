-- Anyone? database design (PostgreSQL)

-- Lets one rule compare "same item" and "overlapping time" together (see bookings).
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE blocks (
  id       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name     TEXT NOT NULL,
  demo     BOOLEAN NOT NULL DEFAULT false,  -- made-up students, hidden from real sign-ups
  speedup  INT NOT NULL DEFAULT 1 CHECK (speedup BETWEEN 1 AND 60)  -- the demo runs its timers faster
);

CREATE TABLE users (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  block_id         INT NOT NULL REFERENCES blocks,
  email            TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  room             TEXT NOT NULL DEFAULT '',  -- shown only once two people are matched
  role             TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  quiet            BOOLEAN NOT NULL DEFAULT false,  -- "don't ask me right now"
  discreet_helper  BOOLEAN NOT NULL DEFAULT false,  -- happy to help with private requests
  away_until       TIMESTAMPTZ,  -- not on campus until then, so their items can't be used
  blocked          BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX users_by_block ON users (block_id);

CREATE TABLE item_types (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  discreet    BOOLEAN NOT NULL DEFAULT false,  -- only discreet helpers are asked
  consumable  BOOLEAN NOT NULL DEFAULT false   -- given away, so there is nothing to return
);

CREATE TABLE items (
  id        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type_id   INT NOT NULL REFERENCES item_types,
  owner_id  INT NOT NULL REFERENCES users,  -- the person who hands it over
  club      TEXT,                           -- set when it belongs to a club and the owner looks after it
  model     TEXT NOT NULL DEFAULT '',       -- such as "Casio fx-991EX", because not every calculator will do
  bookable  BOOLEAN NOT NULL DEFAULT false, -- people may ask for it ahead. The owner still answers each request
  active    BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX items_by_owner ON items (owner_id, type_id);

-- "Anyone have a calculator?"
--   open -> matched     someone accepted
--   open -> expired     nobody accepted, and the borrower did not say that they still need it (see details.sql)
--   open -> cancelled   the asker changed their mind
--   matched -> open     the helper backed out or went silent
CREATE TABLE asks (
  id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asker_id       INT NOT NULL REFERENCES users,
  type_id        INT NOT NULL REFERENCES item_types,
  minutes        INT NOT NULL CHECK (minutes BETWEEN 5 AND 720),  -- how long they need it
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'expired', 'cancelled')),
  round          INT NOT NULL DEFAULT 0,  -- how many groups have been asked so far
  next_round_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One open ask per person, so nobody can flood the block.
CREATE UNIQUE INDEX one_open_ask ON asks (asker_id) WHERE status = 'open';
CREATE INDEX asks_waiting ON asks (next_round_at) WHERE status = 'open';

-- Everyone who was asked, and what they said.
--   waiting   no answer yet
--   yes / no  their answer
--   too_late  said yes, but someone else was first
--   cleared   it was sorted before they had a fair chance to answer
--   ignored   they had time to answer and didn't
CREATE TABLE pings (
  ask_id   INT NOT NULL REFERENCES asks,
  user_id  INT NOT NULL REFERENCES users,
  status   TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'yes', 'no', 'too_late', 'cleared', 'ignored')),
  reason   TEXT NOT NULL,  -- the "Why me?" line
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ask_id, user_id)
);

CREATE INDEX pings_by_user ON pings (user_id, sent_at);

-- "Need it now" and "book ahead" both end up here, so the same rules protect both.
--   held -> out -> returned              the normal path
--   held -> released                     the owner fell through, or nobody recorded a pickup
--   held -> cancelled                    the borrower changed their mind
--   out  -> late -> returned
--   out / late -> disputed -> returned or lost   (an admin decides)
CREATE TABLE bookings (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id      INT NOT NULL REFERENCES items,
  borrower_id  INT NOT NULL REFERENCES users,
  ask_id       INT REFERENCES asks,  -- NULL when it was booked ahead
  during       TSTZRANGE NOT NULL CHECK (NOT isempty(during)),
  collect_by   TIMESTAMPTZ NOT NULL,
  status       TEXT NOT NULL DEFAULT 'held' CHECK (status IN
                 ('held', 'out', 'late', 'returned', 'released', 'cancelled', 'disputed', 'lost')),
  wrong_codes  INT NOT NULL DEFAULT 0,
  start_reminded  BOOLEAN NOT NULL DEFAULT false,  -- both people told that the pickup is close
  reminded     BOOLEAN NOT NULL DEFAULT false,  -- told that the return time is close
  any_unit     BOOLEAN NOT NULL DEFAULT false,  -- they booked a type, so the planner may switch the unit
  model        TEXT,                            -- the only model they can use. NULL means any model
  -- Until the owner says yes, a booking is a request that keeps the time free.
  confirmed_at TIMESTAMPTZ DEFAULT now(),       -- NULL while we wait for the owner
  answer_by    TIMESTAMPTZ,                     -- when we stop waiting
  check_by     TIMESTAMPTZ,                     -- we asked "is this still OK?" and wait until then
  unsure       BOOLEAN NOT NULL DEFAULT false,  -- they didn't answer that, so we look for a backup
  moves        INT NOT NULL DEFAULT 0,          -- how often the planner switched it
  repair_at    TIMESTAMPTZ NOT NULL DEFAULT now(),  -- if the unit is late, when to look for another one (again)
  -- No double bookings: one item can't have two active bookings whose times overlap.
  -- Checked after every statement. Only the planner delays it to the end of its moves, because halfway
  -- through a chain two bookings can share a unit for a moment.
  CONSTRAINT no_double_booking EXCLUDE USING gist (item_id WITH =, during WITH &&)
    WHERE (status IN ('held', 'out', 'late')) DEFERRABLE INITIALLY IMMEDIATE
);

-- An item can be in only one person's hands, even if they keep it past their time.
CREATE UNIQUE INDEX one_holder ON bookings (item_id) WHERE status IN ('out', 'late', 'disputed');
CREATE INDEX bookings_by_borrower ON bookings (borrower_id, status);

-- Owners who are out for a booking: they said no, didn't answer the request or at pickup, or are away.
-- They never get that booking again.
CREATE TABLE refusals (
  booking_id  INT NOT NULL REFERENCES bookings,
  owner_id    INT NOT NULL REFERENCES users,
  PRIMARY KEY (booking_id, owner_id)
);

-- Set when an ask replaces a booking that fell through, so the owners who refused aren't asked again.
ALTER TABLE asks ADD COLUMN replaces_booking INT REFERENCES bookings;

CREATE TABLE reports (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id  INT NOT NULL REFERENCES users,
  reported_id  INT NOT NULL REFERENCES users,
  reason       TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'blocked')),
  handled_by   INT REFERENCES users,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (reporter_id <> reported_id)
);

-- Everything that happened, so an admin can see the full story.
CREATE TABLE events (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ask_id      INT REFERENCES asks,
  booking_id  INT REFERENCES bookings,
  actor_id    INT REFERENCES users,  -- NULL means the app did it
  what        TEXT NOT NULL,
  note        TEXT,
  from_item_id  INT REFERENCES items,  -- for "moved": the unit it had before
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
