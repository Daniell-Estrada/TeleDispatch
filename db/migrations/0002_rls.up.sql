-- Row-level security keyed by per-request settings (see src/db/tenant.ts):
--   app.business_id  tenant of the request
--   app.telegram_id  only set while resolving a Telegram user to a membership
-- The application runs each request as the non-bypass role teledispatch_app.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teledispatch_app') THEN
    CREATE ROLE teledispatch_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

-- Lets the connecting (owner) role do SET LOCAL ROLE teledispatch_app.
GRANT teledispatch_app TO CURRENT_USER;

GRANT USAGE ON SCHEMA public TO teledispatch_app;
GRANT SELECT, UPDATE ON businesses TO teledispatch_app;
GRANT SELECT, INSERT ON users TO teledispatch_app;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON memberships, zones, rate_rules, drivers, customers, orders, order_events
  TO teledispatch_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO teledispatch_app;

CREATE FUNCTION app_business_id() RETURNS bigint
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.business_id', true), '')::bigint $$;

CREATE FUNCTION app_telegram_id() RETURNS bigint
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.telegram_id', true), '')::bigint $$;

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON businesses
  USING (id = app_business_id()) WITH CHECK (id = app_business_id());

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON memberships
  USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id());
-- A user may see their own memberships (in any business) to resolve who they are.
CREATE POLICY self_lookup ON memberships FOR SELECT
  USING (user_id IN (SELECT id FROM users WHERE telegram_id = app_telegram_id()));

ALTER TABLE zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE zones FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON zones
  USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id());

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customers
  USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id());

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON orders
  USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id());

ALTER TABLE order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_events
  USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id());

-- drivers and rate_rules carry no business_id: scope through their parent.
ALTER TABLE drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON drivers
  USING (membership_id IN (SELECT id FROM memberships WHERE business_id = app_business_id()))
  WITH CHECK (membership_id IN (SELECT id FROM memberships WHERE business_id = app_business_id()));

ALTER TABLE rate_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON rate_rules
  USING (zone_id IN (SELECT id FROM zones WHERE business_id = app_business_id()))
  WITH CHECK (zone_id IN (SELECT id FROM zones WHERE business_id = app_business_id()));
