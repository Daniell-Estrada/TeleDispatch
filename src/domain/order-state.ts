import type { OrderState } from "./repositories";

export const ORDER_TRANSITIONS: Record<OrderState, readonly OrderState[]> = {
  received: ["in_preparation", "cancelled"],
  in_preparation: ["ready_for_pickup", "cancelled"],
  ready_for_pickup: ["assigned", "cancelled"],
  assigned: ["on_the_way", "cancelled"],
  on_the_way: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function canTransition(from: OrderState, to: OrderState): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}
