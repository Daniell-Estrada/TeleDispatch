import type { Pool } from "pg";
import { withBusiness, withTelegramId } from "../db/tenant";
import {
  AmbiguousMembershipError,
  NotAMemberError,
  type CustomerActor,
  type Role,
  type StaffActor,
} from "../shared/auth";
import { findCustomerByTelegram } from "./repositories";

interface MembershipLookup {
  id: number;
  business_id: number;
  user_id: number;
  role: Role;
}

export async function resolveStaffActor(pool: Pool, telegramId: number): Promise<StaffActor> {
  const memberships = await withTelegramId(pool, telegramId, async (tx) => {
    const { rows } = await tx.query<MembershipLookup>(
      `SELECT m.id, m.business_id, m.user_id, m.role
         FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE u.telegram_id = $1`,
      [telegramId],
    );
    return rows;
  });
  if (memberships.length === 0) throw new NotAMemberError();
  if (memberships.length > 1) throw new AmbiguousMembershipError();
  const membership = memberships[0]!;
  return {
    kind: "staff",
    userId: membership.user_id,
    membershipId: membership.id,
    businessId: membership.business_id,
    role: membership.role,
  };
}

export async function resolveCustomerActor(
  pool: Pool,
  businessId: number,
  telegramId: number,
): Promise<CustomerActor | null> {
  const [countRow] = await withTelegramId(pool, telegramId, async (tx) => {
    const { rows } = await tx.query<{ n: number }>(
      "SELECT telegram_id_business_count($1::bigint) AS n",
      [telegramId],
    );
    return rows;
  });
  if (countRow && Number(countRow.n) > 1) {
    throw new AmbiguousMembershipError();
  }
  const customer = await withBusiness(pool, businessId, (tx) =>
    findCustomerByTelegram(tx, businessId, telegramId),
  );
  return customer ? { kind: "customer", customerId: customer.id, businessId } : null;
}