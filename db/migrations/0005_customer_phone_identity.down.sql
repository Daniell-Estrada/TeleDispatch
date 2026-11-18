DROP INDEX customers_business_phone_key;
ALTER TABLE customers ALTER COLUMN telegram_id SET NOT NULL;
