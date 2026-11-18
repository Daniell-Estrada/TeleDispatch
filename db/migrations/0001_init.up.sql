CREATE TYPE membership_role AS ENUM ('admin', 'employee', 'driver');
CREATE TYPE driver_availability AS ENUM ('available', 'busy', 'offline');
CREATE TYPE order_state AS ENUM (
  'received', 'in_preparation', 'ready_for_pickup', 'assigned',
  'on_the_way', 'delivered', 'cancelled'
);

CREATE TABLE businesses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  address text NOT NULL,
  phone text,
  hours jsonb NOT NULL DEFAULT '{}'::jsonb,
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb,
  customer_status_enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  telegram_id bigint NOT NULL UNIQUE
);

CREATE TABLE memberships (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role membership_role NOT NULL,
  CONSTRAINT memberships_user_business_key UNIQUE (user_id, business_id)
);

CREATE TABLE zones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  CONSTRAINT zones_business_name_key UNIQUE (business_id, name)
);

CREATE TABLE rate_rules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zone_id bigint NOT NULL REFERENCES zones (id) ON DELETE CASCADE,
  fee numeric(12, 2) NOT NULL CHECK (fee >= 0),
  conditions text
);

CREATE TABLE drivers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  membership_id bigint NOT NULL UNIQUE REFERENCES memberships (id) ON DELETE CASCADE,
  availability driver_availability NOT NULL DEFAULT 'offline',
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  telegram_id bigint NOT NULL,
  name text NOT NULL,
  phone text,
  CONSTRAINT customers_business_telegram_key UNIQUE (business_id, telegram_id)
);

CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  customer_id bigint NOT NULL REFERENCES customers (id),
  zone_id bigint NOT NULL REFERENCES zones (id),
  items text NOT NULL,
  address text NOT NULL,
  notes text,
  payment_method text NOT NULL,
  fee numeric(12, 2) NOT NULL CHECK (fee >= 0),
  state order_state NOT NULL DEFAULT 'received',
  driver_id bigint REFERENCES drivers (id),
  created_by bigint NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  -- date_trunc('minute', timestamptz) is not immutable (depends on session
  -- time zone), so it cannot be indexed directly. The minute bucket is kept
  -- as a UTC timestamp, which is immutable and indexable.
  created_minute timestamp GENERATED ALWAYS AS
    (date_trunc('minute', created_at AT TIME ZONE 'UTC')) STORED
);

CREATE UNIQUE INDEX orders_no_duplicate_per_minute
  ON orders (business_id, customer_id, address, created_minute)
  WHERE state <> 'cancelled';

CREATE INDEX orders_business_state_idx ON orders (business_id, state);

CREATE TABLE order_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  actor_user_id bigint NOT NULL REFERENCES users (id),
  from_state order_state,
  to_state order_state,
  note text,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_events_order_idx ON order_events (order_id, at);
