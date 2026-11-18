import { Pool, types } from "pg";

// Identity ids are bigint; they stay far below 2^53, so read them as numbers.
types.setTypeParser(types.builtins.INT8, Number);

export function createPool(connectionString: string): Pool {
  return new Pool({ connectionString });
}
