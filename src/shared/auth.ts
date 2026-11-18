export type Role = "admin" | "employee" | "driver";

export interface StaffActor {
  kind: "staff";
  userId: number;
  membershipId: number;
  businessId: number;
  role: Role;
}

export interface CustomerActor {
  kind: "customer";
  customerId: number;
  businessId: number;
}

export type Actor = StaffActor | CustomerActor;

export type Action =
  | "configure"
  | "register_order"
  | "assign_order"
  | "change_order_state"
  | "confirm_order"
  | "read_orders";

/**
 * Role matrix. Ownership limits (a driver only touches orders assigned to them,
 * a customer only their own) are enforced by the services on top of this.
 */
const ALLOWED: Record<Role | "customer", readonly Action[]> = {
  admin: ["configure", "register_order", "assign_order", "change_order_state", "read_orders"],
  employee: ["register_order", "assign_order", "read_orders"],
  driver: ["change_order_state", "read_orders"],
  customer: ["confirm_order", "read_orders"],
};

export class AuthorizationError extends Error {}
export class NotAMemberError extends AuthorizationError {
  constructor() {
    super("This Telegram user does not belong to any business");
  }
}
export class AmbiguousMembershipError extends AuthorizationError {
  constructor() {
    super("This Telegram user belongs to more than one business; multi-business is not supported");
  }
}
export class AlreadyRegisteredError extends Error {
  constructor() {
    super("This Telegram user already belongs to a business");
  }
}
export class PermissionDeniedError extends AuthorizationError {
  constructor(action: Action) {
    super(`Permission denied: ${action}`);
  }
}
export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
  }
}

export function can(actor: Actor, action: Action): boolean {
  const key = actor.kind === "staff" ? actor.role : "customer";
  return ALLOWED[key].includes(action);
}

export function assertCan(actor: Actor, action: Action): void {
  if (!can(actor, action)) throw new PermissionDeniedError(action);
}

export function requireStaff(actor: Actor, action: Action): StaffActor {
  assertCan(actor, action);
  if (actor.kind !== "staff") throw new PermissionDeniedError(action);
  return actor;
}

export function requireCustomer(actor: Actor, action: Action): CustomerActor {
  assertCan(actor, action);
  if (actor.kind !== "customer") throw new PermissionDeniedError(action);
  return actor;
}
