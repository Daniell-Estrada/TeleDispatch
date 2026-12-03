import type { Tx } from "../db/tenant";
import type { Role } from "../shared/auth";

export type OrderState =
  | "received" | "in_preparation" | "ready_for_pickup" | "assigned"
  | "on_the_way" | "delivered" | "cancelled";

export interface BusinessRow {
  id: number;
  name: string;
  address: string;
  phone: string | null;
  hours: Record<string, unknown>;
  parameters: { order_cutoff_time?: string };
  customer_status_enabled: boolean;
}
export interface BusinessChanges {
  name?: string;
  address?: string;
  phone?: string;
  hours?: Record<string, unknown>;
  orderCutoffTime?: string;
  customerStatusEnabled?: boolean;
}
export interface ZoneRow { id: number; business_id: number; name: string; active: boolean }
export interface RateRuleRow { id: number; zone_id: number; fee: string; conditions: string | null }
export interface MembershipRow { id: number; business_id: number; user_id: number; role: Role }
export interface DriverRow { id: number; membership_id: number; availability: string; active: boolean }
export interface DriverListingRow extends DriverRow { telegram_id: number }
export interface DriverLoadRow { id: number; telegram_id: number; load: number }
export interface CustomerRow { id: number; business_id: number; telegram_id: number | null; name: string; phone: string | null }
export interface OrderRow {
  id: number;
  business_id: number;
  customer_id: number;
  zone_id: number;
  items: string;
  address: string;
  notes: string | null;
  payment_method: string;
  fee: string;
  state: OrderState;
  driver_id: number | null;
  created_by: number;
  confirmed_at: Date | null;
}
export interface OrderEventRow {
  id: number;
  order_id: number;
  business_id: number;
  actor_user_id: number | null;
  from_state: OrderState | null;
  to_state: OrderState | null;
  note: string | null;
}

export interface NewOrder {
  customerId: number;
  zoneId: number;
  items: string;
  address: string;
  notes?: string;
  paymentMethod: string;
  fee: number;
  createdBy: number;
}

const ORDER_FIELDS = [
  "id", "business_id", "customer_id", "zone_id", "items", "address", "notes",
  "payment_method", "fee", "state", "driver_id", "created_by", "confirmed_at",
];
const ORDER_COLUMNS = ORDER_FIELDS.map((field) => `o.${field}`).join(", ");
const ORDER_RETURNING = ORDER_FIELDS.join(", ");
const BUSINESS_COLUMNS = "id, name, address, phone, hours, parameters, customer_status_enabled";

async function one<T>(tx: Tx, sql: string, params: unknown[]): Promise<T | null> {
  const { rows } = await tx.query(sql, params);
  return (rows[0] as T | undefined) ?? null;
}

async function many<T>(tx: Tx, sql: string, params: unknown[]): Promise<T[]> {
  const { rows } = await tx.query(sql, params);
  return rows as T[];
}

export function getBusiness(tx: Tx, businessId: number) {
  return one<BusinessRow>(tx, `SELECT ${BUSINESS_COLUMNS} FROM businesses WHERE id = $1`, [businessId]);
}

export async function createBusiness(tx: Tx, input: { name: string; address: string; phone: string }) {
  const { rows } = await tx.query("SELECT nextval(pg_get_serial_sequence('businesses', 'id')) AS id");
  const id = rows[0].id as number;
  await tx.query("SELECT set_config('app.business_id', $1, true)", [String(id)]);
  const business = await one<BusinessRow>(
    tx,
    `INSERT INTO businesses (id, name, address, phone) OVERRIDING SYSTEM VALUE
          VALUES ($1, $2, $3, $4) RETURNING ${BUSINESS_COLUMNS}`,
    [id, input.name, input.address, input.phone],
  );
  return business!;
}

export function updateBusiness(tx: Tx, businessId: number, changes: BusinessChanges) {
  return one<BusinessRow>(
    tx,
    `UPDATE businesses
        SET name = COALESCE($2, name), address = COALESCE($3, address), phone = COALESCE($4, phone),
            hours = COALESCE($5::jsonb, hours),
            parameters = parameters || COALESCE($6::jsonb, '{}'::jsonb),
            customer_status_enabled = COALESCE($7, customer_status_enabled)
      WHERE id = $1
  RETURNING ${BUSINESS_COLUMNS}`,
    [
      businessId,
      changes.name ?? null,
      changes.address ?? null,
      changes.phone ?? null,
      changes.hours === undefined ? null : JSON.stringify(changes.hours),
      changes.orderCutoffTime === undefined ? null : JSON.stringify({ order_cutoff_time: changes.orderCutoffTime }),
      changes.customerStatusEnabled ?? null,
    ],
  );
}

export async function countMembershipsByTelegram(tx: Tx, telegramId: number): Promise<number> {
  const { rows } = await tx.query(
    "SELECT count(*)::int AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.telegram_id = $1",
    [telegramId],
  );
  return rows[0].n;
}

export function createZone(tx: Tx, businessId: number, name: string) {
  return one<ZoneRow>(
    tx,
    "INSERT INTO zones (business_id, name) VALUES ($1, $2) RETURNING id, business_id, name, active",
    [businessId, name],
  );
}

export function listZones(tx: Tx, businessId: number) {
  return many<ZoneRow>(
    tx,
    "SELECT id, business_id, name, active FROM zones WHERE business_id = $1 ORDER BY id",
    [businessId],
  );
}

export function renameZone(tx: Tx, businessId: number, zoneId: number, name: string) {
  return one<ZoneRow>(
    tx,
    "UPDATE zones SET name = $3 WHERE id = $2 AND business_id = $1 RETURNING id, business_id, name, active",
    [businessId, zoneId, name],
  );
}

export function setZoneActive(tx: Tx, businessId: number, zoneId: number, active: boolean) {
  return one<ZoneRow>(
    tx,
    "UPDATE zones SET active = $3 WHERE id = $2 AND business_id = $1 RETURNING id, business_id, name, active",
    [businessId, zoneId, active],
  );
}

export function createRateRule(tx: Tx, businessId: number, zoneId: number, fee: number, conditions?: string) {
  return one<RateRuleRow>(
    tx,
    `INSERT INTO rate_rules (zone_id, fee, conditions)
          SELECT z.id, $3, $4 FROM zones z WHERE z.id = $2 AND z.business_id = $1
      RETURNING id, zone_id, fee, conditions`,
    [businessId, zoneId, fee, conditions ?? null],
  );
}

export function updateRateRule(tx: Tx, businessId: number, zoneId: number, fee: number, conditions?: string) {
  return one<RateRuleRow>(
    tx,
    `UPDATE rate_rules r SET fee = $3, conditions = $4
       FROM zones z
      WHERE r.zone_id = z.id AND z.id = $2 AND z.business_id = $1
  RETURNING r.id, r.zone_id, r.fee, r.conditions`,
    [businessId, zoneId, fee, conditions ?? null],
  );
}

export function getZoneCoverage(tx: Tx, businessId: number, zoneId: number) {
  return one<{ active: boolean; fee: string | null }>(
    tx,
    `SELECT z.active, r.fee
       FROM zones z LEFT JOIN rate_rules r ON r.zone_id = z.id
      WHERE z.id = $2 AND z.business_id = $1
      ORDER BY r.id DESC LIMIT 1`,
    [businessId, zoneId],
  );
}

export function listRateRules(tx: Tx, businessId: number) {
  return many<RateRuleRow>(
    tx,
    `SELECT r.id, r.zone_id, r.fee, r.conditions
       FROM rate_rules r JOIN zones z ON z.id = r.zone_id
      WHERE z.business_id = $1 ORDER BY r.id`,
    [businessId],
  );
}

export function listMemberships(tx: Tx, businessId: number) {
  return many<MembershipRow>(
    tx,
    "SELECT id, business_id, user_id, role FROM memberships WHERE business_id = $1 ORDER BY id",
    [businessId],
  );
}

export async function addMembership(tx: Tx, businessId: number, telegramId: number, role: Role) {
  await tx.query("INSERT INTO users (telegram_id) VALUES ($1) ON CONFLICT (telegram_id) DO NOTHING", [telegramId]);
  return one<MembershipRow>(
    tx,
    `INSERT INTO memberships (business_id, user_id, role)
          SELECT $1, u.id, $3 FROM users u WHERE u.telegram_id = $2
      RETURNING id, business_id, user_id, role`,
    [businessId, telegramId, role],
  );
}

export function createDriver(tx: Tx, businessId: number, membershipId: number) {
  return one<DriverRow>(
    tx,
    `INSERT INTO drivers (membership_id)
          SELECT m.id FROM memberships m WHERE m.id = $2 AND m.business_id = $1
      RETURNING id, membership_id, availability, active`,
    [businessId, membershipId],
  );
}

export function getDriver(tx: Tx, businessId: number, driverId: number) {
  return one<DriverRow>(
    tx,
    `SELECT d.id, d.membership_id, d.availability, d.active
       FROM drivers d JOIN memberships m ON m.id = d.membership_id
      WHERE d.id = $2 AND m.business_id = $1`,
    [businessId, driverId],
  );
}

export function listDrivers(tx: Tx, businessId: number) {
  return many<DriverListingRow>(
    tx,
    `SELECT d.id, d.membership_id, d.availability, d.active, u.telegram_id
       FROM drivers d
       JOIN memberships m ON m.id = d.membership_id
       JOIN users u ON u.id = m.user_id
      WHERE m.business_id = $1 ORDER BY d.id`,
    [businessId],
  );
}

export function setDriverActive(tx: Tx, businessId: number, driverId: number, active: boolean) {
  return one<DriverRow>(
    tx,
    `UPDATE drivers d SET active = $3
       FROM memberships m
      WHERE d.id = $2 AND m.id = d.membership_id AND m.business_id = $1
  RETURNING d.id, d.membership_id, d.availability, d.active`,
    [businessId, driverId, active],
  );
}

export function getDriverByMembership(tx: Tx, businessId: number, membershipId: number) {
  return one<DriverRow>(
    tx,
    `SELECT d.id, d.membership_id, d.availability, d.active
       FROM drivers d JOIN memberships m ON m.id = d.membership_id
      WHERE d.membership_id = $2 AND m.business_id = $1`,
    [businessId, membershipId],
  );
}

export function createCustomer(tx: Tx, businessId: number, telegramId: number | null, name: string, phone?: string) {
  return one<CustomerRow>(
    tx,
    `INSERT INTO customers (business_id, telegram_id, name, phone) VALUES ($1, $2, $3, $4)
      RETURNING id, business_id, telegram_id, name, phone`,
    [businessId, telegramId, name, phone ?? null],
  );
}

export function findCustomerByTelegram(tx: Tx, businessId: number, telegramId: number) {
  return one<CustomerRow>(
    tx,
    "SELECT id, business_id, telegram_id, name, phone FROM customers WHERE business_id = $1 AND telegram_id = $2",
    [businessId, telegramId],
  );
}

export function getCustomer(tx: Tx, businessId: number, customerId: number) {
  return one<CustomerRow>(
    tx,
    "SELECT id, business_id, telegram_id, name, phone FROM customers WHERE business_id = $1 AND id = $2",
    [businessId, customerId],
  );
}

export function findCustomerByPhone(tx: Tx, businessId: number, phone: string) {
  return one<CustomerRow>(
    tx,
    "SELECT id, business_id, telegram_id, name, phone FROM customers WHERE business_id = $1 AND phone = $2",
    [businessId, phone],
  );
}

export function createOrder(tx: Tx, businessId: number, order: NewOrder) {
  return one<OrderRow>(
    tx,
    `INSERT INTO orders (business_id, customer_id, zone_id, items, address, notes, payment_method, fee, created_by)
          SELECT $1, c.id, z.id, $4, $5, $6, $7, $8, $9
            FROM customers c, zones z
           WHERE c.id = $2 AND c.business_id = $1 AND z.id = $3 AND z.business_id = $1
      RETURNING ${ORDER_RETURNING}`,
    [
      businessId, order.customerId, order.zoneId, order.items, order.address,
      order.notes ?? null, order.paymentMethod, order.fee, order.createdBy,
    ],
  );
}

export function getOrder(tx: Tx, businessId: number, orderId: number) {
  return one<OrderRow>(
    tx,
    `SELECT ${ORDER_COLUMNS} FROM orders o WHERE o.id = $2 AND o.business_id = $1`,
    [businessId, orderId],
  );
}

export function listOrders(tx: Tx, businessId: number, scope: { customerId?: number; driverId?: number } = {}) {
  return many<OrderRow>(
    tx,
    `SELECT ${ORDER_COLUMNS} FROM orders o
      WHERE o.business_id = $1
        AND ($2::bigint IS NULL OR o.customer_id = $2)
        AND ($3::bigint IS NULL OR o.driver_id = $3)
      ORDER BY o.id`,
    [businessId, scope.customerId ?? null, scope.driverId ?? null],
  );
}

export function assignDriver(tx: Tx, businessId: number, orderId: number, driverId: number) {
  return one<OrderRow>(
    tx,
    `UPDATE orders o SET driver_id = $3, state = 'assigned', updated_at = now()
      WHERE o.id = $2 AND o.business_id = $1 AND o.state = 'ready_for_pickup'
        AND EXISTS (SELECT 1 FROM drivers d JOIN memberships m ON m.id = d.membership_id
                     WHERE d.id = $3 AND m.business_id = $1)
  RETURNING ${ORDER_COLUMNS}`,
    [businessId, orderId, driverId],
  );
}

export function reassignDriver(tx: Tx, businessId: number, orderId: number, driverId: number) {
  return one<OrderRow>(
    tx,
    `UPDATE orders o SET driver_id = $3, updated_at = now()
      WHERE o.id = $2 AND o.business_id = $1 AND o.state = 'assigned'
  RETURNING ${ORDER_COLUMNS}`,
    [businessId, orderId, driverId],
  );
}

export function listActiveDriverLoads(tx: Tx, businessId: number) {
  return many<DriverLoadRow>(
    tx,
    `SELECT d.id, u.telegram_id, count(o.id)::int AS load
       FROM drivers d
       JOIN memberships m ON m.id = d.membership_id
       JOIN users u ON u.id = m.user_id
       LEFT JOIN orders o ON o.driver_id = d.id AND o.state = 'on_the_way'
      WHERE m.business_id = $1 AND d.active
      GROUP BY d.id, u.telegram_id ORDER BY d.id`,
    [businessId],
  );
}

export function setOrderState(
  tx: Tx,
  businessId: number,
  orderId: number,
  fromState: OrderState,
  toState: OrderState,
) {
  return one<OrderRow>(
    tx,
    `UPDATE orders o SET state = $4, updated_at = now()
      WHERE o.id = $2 AND o.business_id = $1 AND o.state = $3
  RETURNING ${ORDER_COLUMNS}`,
    [businessId, orderId, fromState, toState],
  );
}

export function confirmOrder(tx: Tx, businessId: number, orderId: number, customerId: number) {
  return one<OrderRow>(
    tx,
    `UPDATE orders o SET confirmed_at = now(), updated_at = now()
      WHERE o.id = $2 AND o.business_id = $1 AND o.customer_id = $3
        AND o.state <> 'cancelled' AND o.confirmed_at IS NULL
  RETURNING ${ORDER_COLUMNS}`,
    [businessId, orderId, customerId],
  );
}

export function insertConfirmationEvent(tx: Tx, businessId: number, orderId: number) {
  return one<OrderEventRow>(
    tx,
    `INSERT INTO order_events (order_id, business_id)
          SELECT o.id, $1 FROM orders o WHERE o.id = $2 AND o.business_id = $1
      RETURNING id, order_id, business_id, actor_user_id, from_state, to_state, note`,
    [businessId, orderId],
  );
}

export function findOrderByCode(tx: Tx, businessId: number, code: string) {
  return one<OrderRow>(
    tx,
    `SELECT ${ORDER_COLUMNS} FROM orders o WHERE o.business_id = $1 AND o.confirmation_code = $2`,
    [businessId, code],
  );
}

export async function getConfirmationCode(tx: Tx, businessId: number, orderId: number) {
  const row = await one<{ confirmation_code: string }>(
    tx,
    "SELECT confirmation_code FROM orders WHERE id = $2 AND business_id = $1",
    [businessId, orderId],
  );
  return row?.confirmation_code ?? null;
}

export function linkCustomerTelegram(tx: Tx, businessId: number, customerId: number, telegramId: number) {
  return one<CustomerRow>(
    tx,
    `UPDATE customers SET telegram_id = $3
      WHERE id = $2 AND business_id = $1 AND (telegram_id IS NULL OR telegram_id = $3)
  RETURNING id, business_id, telegram_id, name, phone`,
    [businessId, customerId, telegramId],
  );
}

export function insertOrderEvent(
  tx: Tx,
  businessId: number,
  orderId: number,
  actorUserId: number,
  fromState: OrderState | null,
  toState: OrderState,
) {
  return one<OrderEventRow>(
    tx,
    `INSERT INTO order_events (order_id, business_id, actor_user_id, from_state, to_state)
          SELECT o.id, $1, $3, $4, $5 FROM orders o WHERE o.id = $2 AND o.business_id = $1
      RETURNING id, order_id, business_id, actor_user_id, from_state, to_state, note`,
    [businessId, orderId, actorUserId, fromState, toState],
  );
}

export function insertOrderNote(tx: Tx, businessId: number, orderId: number, actorUserId: number, note: string) {
  return one<OrderEventRow>(
    tx,
    `INSERT INTO order_events (order_id, business_id, actor_user_id, note)
          SELECT o.id, $1, $3, $4 FROM orders o WHERE o.id = $2 AND o.business_id = $1
      RETURNING id, order_id, business_id, actor_user_id, from_state, to_state, note`,
    [businessId, orderId, actorUserId, note],
  );
}

export function listOrderEvents(tx: Tx, businessId: number, orderId: number) {
  return many<OrderEventRow>(
    tx,
    `SELECT id, order_id, business_id, actor_user_id, from_state, to_state, note
       FROM order_events WHERE business_id = $1 AND order_id = $2 ORDER BY id`,
    [businessId, orderId],
  );
}

export interface OrderReportFilter {
  from?: Date;
  to?: Date;
  state?: OrderState;
  driverId?: number;
  zoneId?: number;
}

const REPORT_WHERE = `o.business_id = $1
        AND ($2::timestamptz IS NULL OR o.created_at >= $2)
        AND ($3::timestamptz IS NULL OR o.created_at < $3)
        AND ($4::text IS NULL OR o.state::text = $4)
        AND ($5::bigint IS NULL OR o.driver_id = $5)
        AND ($6::bigint IS NULL OR o.zone_id = $6)`;

function reportParams(businessId: number, filter: OrderReportFilter) {
  return [
    businessId,
    filter.from ?? null,
    filter.to ?? null,
    filter.state ?? null,
    filter.driverId ?? null,
    filter.zoneId ?? null,
  ];
}

export function listReportOrders(tx: Tx, businessId: number, filter: OrderReportFilter) {
  return many<OrderRow>(
    tx,
    `SELECT ${ORDER_COLUMNS} FROM orders o WHERE ${REPORT_WHERE} ORDER BY o.id`,
    reportParams(businessId, filter),
  );
}

export function countOrdersByState(tx: Tx, businessId: number, filter: OrderReportFilter) {
  return many<{ state: OrderState; count: number }>(
    tx,
    `SELECT o.state::text AS state, count(*)::int AS count FROM orders o
      WHERE ${REPORT_WHERE} GROUP BY o.state ORDER BY o.state`,
    reportParams(businessId, filter),
  );
}

export function countOrdersByDriver(tx: Tx, businessId: number, filter: OrderReportFilter) {
  return many<{ driver_id: number | null; count: number }>(
    tx,
    `SELECT o.driver_id, count(*)::int AS count FROM orders o
      WHERE ${REPORT_WHERE} GROUP BY o.driver_id ORDER BY o.driver_id NULLS LAST`,
    reportParams(businessId, filter),
  );
}
