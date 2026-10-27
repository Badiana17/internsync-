-- Helper used by every mutable table: automatically sets updated_at = now()
-- whenever a row is updated, so the app never has to remember to do it.
CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
