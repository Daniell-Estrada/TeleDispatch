ALTER TABLE customers ALTER COLUMN telegram_id DROP NOT NULL;
CREATE UNIQUE INDEX customers_business_phone_key ON customers (business_id, phone) WHERE phone IS NOT NULL;
