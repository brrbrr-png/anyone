-- Live updates. Every event tells all servers which people should look again. PostgreSQL sends the
-- message only when the change is saved, so a phone never looks too early.
CREATE FUNCTION tell_phones() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('changes', string_agg(person::text, ',')) FROM (
    SELECT asker_id AS person FROM asks WHERE id = NEW.ask_id
    UNION SELECT user_id FROM pings WHERE ask_id = NEW.ask_id
    UNION SELECT borrower_id FROM bookings WHERE id = NEW.booking_id
    UNION SELECT i.owner_id FROM bookings b JOIN items i ON i.id = b.item_id WHERE b.id = NEW.booking_id
    UNION SELECT owner_id FROM items WHERE id = NEW.from_item_id
    UNION SELECT b.borrower_id FROM plan_moves m JOIN bookings b ON b.id = m.booking_id WHERE m.plan_id = NEW.plan_id
    UNION SELECT i.owner_id FROM plan_moves m JOIN items i ON i.id = m.to_item_id WHERE m.plan_id = NEW.plan_id) people;
  RETURN NULL;
END $$;

CREATE TRIGGER events_tell_phones AFTER INSERT ON events FOR EACH ROW EXECUTE FUNCTION tell_phones();
