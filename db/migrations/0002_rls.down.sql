-- The cluster-level role teledispatch_app is intentionally kept: roles are
-- shared by every database in the cluster. Its table grants disappear with 0001.
DROP POLICY tenant_isolation ON rate_rules;
DROP POLICY tenant_isolation ON drivers;
DROP POLICY tenant_isolation ON order_events;
DROP POLICY tenant_isolation ON orders;
DROP POLICY tenant_isolation ON customers;
DROP POLICY tenant_isolation ON zones;
DROP POLICY self_lookup ON memberships;
DROP POLICY tenant_isolation ON memberships;
DROP POLICY tenant_isolation ON businesses;

ALTER TABLE rate_rules NO FORCE ROW LEVEL SECURITY;
ALTER TABLE rate_rules DISABLE ROW LEVEL SECURITY;
ALTER TABLE drivers NO FORCE ROW LEVEL SECURITY;
ALTER TABLE drivers DISABLE ROW LEVEL SECURITY;
ALTER TABLE order_events NO FORCE ROW LEVEL SECURITY;
ALTER TABLE order_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE orders NO FORCE ROW LEVEL SECURITY;
ALTER TABLE orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE customers NO FORCE ROW LEVEL SECURITY;
ALTER TABLE customers DISABLE ROW LEVEL SECURITY;
ALTER TABLE zones NO FORCE ROW LEVEL SECURITY;
ALTER TABLE zones DISABLE ROW LEVEL SECURITY;
ALTER TABLE memberships NO FORCE ROW LEVEL SECURITY;
ALTER TABLE memberships DISABLE ROW LEVEL SECURITY;
ALTER TABLE businesses NO FORCE ROW LEVEL SECURITY;
ALTER TABLE businesses DISABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM teledispatch_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM teledispatch_app;
REVOKE USAGE ON SCHEMA public FROM teledispatch_app;

DROP FUNCTION app_telegram_id();
DROP FUNCTION app_business_id();
