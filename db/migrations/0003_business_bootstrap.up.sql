-- /start creates a business as the app role. The existing tenant_isolation policy
-- (WITH CHECK id = app_business_id()) still confines the new row to the tenant
-- the request sets before inserting, so only the INSERT grant is missing.
GRANT INSERT ON businesses TO teledispatch_app;
