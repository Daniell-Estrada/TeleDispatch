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

const ACTION_LABELS: Record<Action, string> = {
  configure: "configurar el negocio",
  register_order: "registrar pedidos",
  assign_order: "asignar pedidos",
  change_order_state: "cambiar el estado de pedidos",
  confirm_order: "confirmar pedidos",
  read_orders: "consultar pedidos",
};

const ALLOWED: Record<Role | "customer", readonly Action[]> = {
  admin: ["configure", "register_order", "assign_order", "change_order_state", "read_orders"],
  employee: ["register_order", "assign_order", "read_orders"],
  driver: ["change_order_state", "read_orders"],
  customer: ["confirm_order", "read_orders"],
};

export class AuthorizationError extends Error {}
export class NotAMemberError extends AuthorizationError {
  constructor() {
    super("Este usuario de Telegram no pertenece a ningún negocio");
  }
}
export class AmbiguousMembershipError extends AuthorizationError {
  constructor() {
    super("Este usuario de Telegram pertenece a más de un negocio; no se admite multinegocio");
  }
}
export class AlreadyRegisteredError extends Error {
  constructor() {
    super("Este usuario de Telegram ya pertenece a un negocio");
  }
}
export class PermissionDeniedError extends AuthorizationError {
  constructor(action: Action) {
    super(`Permiso denegado: no tienes autorización para ${ACTION_LABELS[action]}`);
  }
}
export class ValidationError extends Error {}
export class NotFoundError extends Error {
  constructor(what: string) {
    super(`No se encontró ${what}`);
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
