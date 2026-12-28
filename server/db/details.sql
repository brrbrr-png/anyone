-- What a person adds to a request or an item: a description, a model, and a meeting place.
-- Everything here can run again on a database that already has it, so an older database gets it when the server starts.

ALTER TABLE item_types ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT 'room';
ALTER TABLE item_types ADD COLUMN IF NOT EXISTS models TEXT[] NOT NULL DEFAULT '{}';  -- the usual choices. Empty means that any one will do

ALTER TABLE users ADD COLUMN IF NOT EXISTS place TEXT NOT NULL DEFAULT '';  -- where they usually meet. Only a first suggestion

ALTER TABLE items ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 80);  -- the borrower sees it after the yes

ALTER TABLE asks ADD COLUMN IF NOT EXISTS model TEXT;  -- NULL means any model
ALTER TABLE asks ADD COLUMN IF NOT EXISTS note  TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 80);  -- everyone who is asked sees it
ALTER TABLE asks ADD COLUMN IF NOT EXISTS place TEXT NOT NULL DEFAULT '';

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS note  TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 80);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place TEXT NOT NULL DEFAULT '';
-- The borrower says that they gave it back. The owner has a day to disagree.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS claimed_back_at TIMESTAMPTZ;
-- A lost item stops its borrower from borrowing until an admin allows it again.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS forgiven BOOLEAN NOT NULL DEFAULT false;
