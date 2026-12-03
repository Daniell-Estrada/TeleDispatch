export function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(`Los tests borran el esquema; DATABASE_URL debe apuntar a una base terminada en _test, no a "${name}"`);
  }
}
