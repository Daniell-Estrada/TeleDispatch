import { createPool } from "./index";
import { migrateDown, migrateUp } from "./migrate";

const direction = process.argv[2];
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
if (direction !== "up" && direction !== "down") {
  throw new Error("Usage: migrate-cli.ts up | down [steps]");
}

const pool = createPool(url);
try {
  const names =
    direction === "up" ? await migrateUp(pool) : await migrateDown(pool, Number(process.argv[3] ?? Infinity));
  console.log(`${direction}: ${names.length ? names.join(", ") : "nothing to do"}`);
} finally {
  await pool.end();
}
