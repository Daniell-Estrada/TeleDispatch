import { describe, expect, test } from "bun:test";
import { canTransition, ORDER_TRANSITIONS } from "../../src/domain/order-state";
import type { OrderState } from "../../src/domain/repositories";

const STATES: OrderState[] = [
  "received", "in_preparation", "ready_for_pickup", "assigned", "on_the_way", "delivered", "cancelled",
];

const FORWARD: Array<[OrderState, OrderState]> = [
  ["received", "in_preparation"],
  ["in_preparation", "ready_for_pickup"],
  ["ready_for_pickup", "assigned"],
  ["assigned", "on_the_way"],
  ["on_the_way", "delivered"],
];

const NON_FINAL = STATES.filter((state) => state !== "delivered" && state !== "cancelled");

describe("order transition table", () => {
  test("allows exactly the five forward steps and cancelling from a non-final state", () => {
    const allowed = STATES.flatMap((from) => STATES.filter((to) => canTransition(from, to)).map((to) => [from, to]));
    const expected = [...FORWARD, ...NON_FINAL.map((from) => [from, "cancelled"])];
    expect(allowed.map((pair) => pair.join(">")).sort()).toEqual(expected.map((pair) => pair.join(">")).sort());
  });

  test("allows no transition out of a final state", () => {
    expect(ORDER_TRANSITIONS.delivered).toEqual([]);
    expect(ORDER_TRANSITIONS.cancelled).toEqual([]);
  });

  test("rejects skipping states and going backwards", () => {
    expect(canTransition("received", "delivered")).toBe(false);
    expect(canTransition("received", "ready_for_pickup")).toBe(false);
    expect(canTransition("assigned", "in_preparation")).toBe(false);
    expect(canTransition("received", "received")).toBe(false);
  });
});
