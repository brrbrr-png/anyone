-- A plan is a proposal to move bookings to other units. Nothing moves until everyone has said yes.
--   asking -> done      everyone said yes, and all moves were saved together
--   asking -> refused   someone said no
--   asking -> timeout   someone didn't answer in time
--   asking -> changed   it is no longer needed or no longer possible
CREATE TABLE plans (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  INT NOT NULL REFERENCES bookings,  -- the booking that needs another unit
  block_id    INT NOT NULL REFERENCES blocks,
  type_id     INT NOT NULL REFERENCES item_types,
  status      TEXT NOT NULL DEFAULT 'asking' CHECK (status IN ('asking', 'done', 'refused', 'timeout', 'changed')),
  answer_by   TIMESTAMPTZ NOT NULL
);

CREATE INDEX plans_asking ON plans (answer_by) WHERE status = 'asking';

-- One row for each booking that would move. Two people must agree: the borrower and the new owner.
CREATE TABLE plan_moves (
  plan_id       INT NOT NULL REFERENCES plans,
  booking_id    INT NOT NULL REFERENCES bookings,
  from_item_id  INT NOT NULL REFERENCES items,
  to_item_id    INT NOT NULL REFERENCES items,
  borrower_yes  BOOLEAN,  -- NULL means no answer yet
  owner_yes     BOOLEAN,
  PRIMARY KEY (plan_id, booking_id)
);

CREATE INDEX plan_moves_by_booking ON plan_moves (booking_id);
CREATE INDEX plan_moves_by_unit ON plan_moves (to_item_id);

ALTER TABLE events ADD COLUMN plan_id INT REFERENCES plans;

-- Units that we keep free while people answer.
CREATE VIEW holds AS
  SELECT m.to_item_id AS item_id, b.during, b.borrower_id
  FROM plans p JOIN plan_moves m ON m.plan_id = p.id JOIN bookings b ON b.id = m.booking_id WHERE p.status = 'asking';

-- Every time that a unit can't be booked: it is promised, kept for a plan, or its owner is away.
CREATE VIEW taken AS
  SELECT item_id, during FROM bookings WHERE status IN ('held', 'out', 'late')
  UNION ALL SELECT item_id, during FROM holds
  UNION ALL SELECT i.id, tstzrange(now(), u.away_until) FROM items i JOIN users u ON u.id = i.owner_id WHERE u.away_until > now();
