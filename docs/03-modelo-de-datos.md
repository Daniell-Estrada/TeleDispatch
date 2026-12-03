# 03 - Modelo de datos

Fuente: `db/migrations/0001` a `0007` (archivos `.up.sql`). Motor: PostgreSQL. Todas las claves primarias son `bigint GENERATED ALWAYS AS IDENTITY`.

## 1. Tipos enumerados (0001)

| Tipo | Valores |
| --- | --- |
| `membership_role` | admin, employee, driver |
| `driver_availability` | available, busy, offline |
| `order_state` | received, in_preparation, ready_for_pickup, assigned, on_the_way, delivered, cancelled |

## 2. Tablas

### businesses
`id`, `name text NOT NULL`, `address text NOT NULL`, `phone text`, `hours jsonb NOT NULL DEFAULT '{}'`, `parameters jsonb NOT NULL DEFAULT '{}'`, `customer_status_enabled boolean NOT NULL DEFAULT false`.

### users
`id`, `telegram_id bigint NOT NULL UNIQUE`.

### memberships
`id`, `business_id NOT NULL` (FK businesses, ON DELETE CASCADE), `user_id NOT NULL` (FK users, ON DELETE CASCADE), `role membership_role NOT NULL`. Restricción `memberships_user_business_key UNIQUE (user_id, business_id)`.

### zones
`id`, `business_id NOT NULL` (FK businesses, CASCADE), `name text NOT NULL`, `active boolean NOT NULL DEFAULT true`. Restricción `zones_business_name_key UNIQUE (business_id, name)`.

### rate_rules
`id`, `zone_id NOT NULL` (FK zones, CASCADE), `fee numeric(12,2) NOT NULL CHECK (fee >= 0)`, `conditions text`.

### drivers
`id`, `membership_id NOT NULL UNIQUE` (FK memberships, CASCADE), `availability driver_availability NOT NULL DEFAULT 'offline'`, `active boolean NOT NULL DEFAULT true`.

### customers
`id`, `business_id NOT NULL` (FK businesses, CASCADE), `telegram_id bigint` (admite nulo desde 0005), `name text NOT NULL`, `phone text`. Restricción `customers_business_telegram_key UNIQUE (business_id, telegram_id)`.

### orders
`id`, `business_id NOT NULL` (FK businesses, CASCADE), `customer_id NOT NULL` (FK customers), `zone_id NOT NULL` (FK zones), `items text NOT NULL`, `address text NOT NULL`, `notes text`, `payment_method text NOT NULL`, `fee numeric(12,2) NOT NULL CHECK (fee >= 0)`, `state order_state NOT NULL DEFAULT 'received'`, `driver_id` (FK drivers, nulo), `created_by NOT NULL` (FK users), `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`, `confirmed_at timestamptz`, `created_minute timestamp GENERATED ALWAYS AS (date_trunc('minute', created_at AT TIME ZONE 'UTC')) STORED`, `confirmation_code text NOT NULL DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)` (0006).

La columna `created_minute` es una columna generada en UTC: `date_trunc('minute', timestamptz)` no es inmutable y no se puede indexar directamente.

### order_events
`id`, `order_id NOT NULL` (FK orders, CASCADE), `business_id NOT NULL` (FK businesses, CASCADE), `actor_user_id` (FK users; admite nulo desde 0006), `from_state order_state`, `to_state order_state`, `note text`, `at timestamptz NOT NULL DEFAULT now()`.

Un evento de nota o de confirmación del cliente tiene `to_state` nulo y no cambia el estado.

## 3. Relaciones

- businesses 1..N memberships, zones, customers, orders, order_events.
- users 1..N memberships; users 1..N orders (`created_by`) y eventos (`actor_user_id`).
- memberships 1..1 drivers (cuando el rol es driver).
- zones 1..N rate_rules; zones 1..N orders.
- customers 1..N orders; drivers 1..N orders (`driver_id`).
- orders 1..N order_events.

## 4. Índices y restricciones únicas

| Nombre | Definición | Migración |
| --- | --- | --- |
| `users_telegram_id_key` (implícito) | UNIQUE (telegram_id) | 0001 |
| `memberships_user_business_key` | UNIQUE (user_id, business_id) | 0001 |
| `zones_business_name_key` | UNIQUE (business_id, name) | 0001 |
| `drivers_membership_id_key` (implícito) | UNIQUE (membership_id) | 0001 |
| `customers_business_telegram_key` | UNIQUE (business_id, telegram_id) | 0001 |
| `orders_no_duplicate_per_minute` | UNIQUE (business_id, customer_id, address, created_minute) WHERE state <> 'cancelled' | 0001 |
| `orders_business_state_idx` | (business_id, state) | 0001 |
| `order_events_order_idx` | (order_id, at) | 0001 |
| `customers_business_phone_key` | UNIQUE (business_id, phone) WHERE phone IS NOT NULL | 0005 |
| `orders_business_confirmation_code_key` | UNIQUE (business_id, confirmation_code) | 0006 |

## 5. Seguridad a nivel de fila (0002)

- Rol `teledispatch_app` (`NOLOGIN NOSUPERUSER NOBYPASSRLS`); la aplicación ejecuta cada solicitud con `SET LOCAL ROLE teledispatch_app`.
- Funciones `app_business_id()` y `app_telegram_id()` leen los ajustes de sesión `app.business_id` y `app.telegram_id`.
- RLS habilitado y forzado (`ENABLE` y `FORCE`) en: businesses, memberships, zones, customers, orders, order_events, drivers, rate_rules.
- Política `tenant_isolation` (USING y WITH CHECK):
  - businesses: `id = app_business_id()`.
  - memberships, zones, customers, orders, order_events: `business_id = app_business_id()`.
  - drivers: `membership_id` pertenece a una membresía del negocio actual.
  - rate_rules: `zone_id` pertenece a una zona del negocio actual.
- Política adicional `self_lookup` (SELECT) en memberships: un usuario ve sus propias membresías en cualquier negocio, para resolver quién es.
- Permisos concedidos a `teledispatch_app`: SELECT y UPDATE en businesses (más INSERT desde 0003); SELECT e INSERT en users; SELECT, INSERT, UPDATE y DELETE en memberships, zones, rate_rules, drivers, customers, orders y order_events; USO de las secuencias.

## 6. Triggers (0004)

`memberships_driver_single_business`: BEFORE INSERT OR UPDATE OF user_id, business_id, role en memberships, función `memberships_driver_single_business()` (`SECURITY DEFINER`, `search_path = public`, bloqueo asesor por `user_id`). Si el usuario tiene una membresía en otro negocio y alguna de las dos es de rol driver, lanza la excepción "a driver cannot belong to more than one business" (código 23505, restricción `memberships_driver_single_business`).

## 7. Historial de migraciones

| Migración | Cambio |
| --- | --- |
| 0001_init | Tipos, tablas, índices y restricciones base. |
| 0002_rls | Rol de aplicación, funciones, grants, RLS y políticas. |
| 0003_business_bootstrap | `GRANT INSERT ON businesses` para el rol de aplicación. |
| 0004_driver_single_business | Trigger de un solo negocio por domiciliario. |
| 0005_customer_phone_identity | `customers.telegram_id` admite nulo; índice único (business_id, phone). |
| 0006_order_confirmation_code | `orders.confirmation_code`, su índice único y `order_events.actor_user_id` admite nulo. |
| 0007_telegram_id_used_elsewhere | Funciones `telegram_id_used_elsewhere` y `telegram_id_business_count` (`SECURITY DEFINER`) que detectan si un id de Telegram ya pertenece a otro negocio, como cliente o como personal. |

Cada migración tiene su par `.down.sql`.
