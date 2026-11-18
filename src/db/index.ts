import { Pool, types } from "pg";

types.setTypeParser(types.builtins.INT8, Number);

export function createPool(connectionString: string): Pool {
  return new Pool({ connectionString });
}
