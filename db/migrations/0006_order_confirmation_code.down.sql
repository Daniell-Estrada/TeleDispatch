DELETE FROM order_events WHERE actor_user_id IS NULL;
ALTER TABLE order_events ALTER COLUMN actor_user_id SET NOT NULL;
DROP INDEX orders_business_confirmation_code_key;
ALTER TABLE orders DROP COLUMN confirmation_code;
