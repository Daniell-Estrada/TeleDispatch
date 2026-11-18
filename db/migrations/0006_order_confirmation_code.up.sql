ALTER TABLE orders ADD COLUMN confirmation_code text NOT NULL
  DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
CREATE UNIQUE INDEX orders_business_confirmation_code_key ON orders (business_id, confirmation_code);
ALTER TABLE order_events ALTER COLUMN actor_user_id DROP NOT NULL;
