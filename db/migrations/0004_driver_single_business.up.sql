-- RLS hides memberships of other businesses from tenant-scoped requests, so the
-- rule "a driver belongs to exactly one business" cannot be checked from the
-- application. The trigger function runs as its (superuser) owner and sees all rows.
CREATE FUNCTION memberships_driver_single_business() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(NEW.user_id);
  IF EXISTS (
    SELECT 1 FROM memberships m
     WHERE m.user_id = NEW.user_id
       AND m.business_id <> NEW.business_id
       AND (m.role = 'driver' OR NEW.role = 'driver')
  ) THEN
    RAISE EXCEPTION 'a driver cannot belong to more than one business'
      USING ERRCODE = '23505', CONSTRAINT = 'memberships_driver_single_business';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER memberships_driver_single_business
  BEFORE INSERT OR UPDATE OF user_id, business_id, role ON memberships
  FOR EACH ROW EXECUTE FUNCTION memberships_driver_single_business();
