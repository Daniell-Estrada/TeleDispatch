import { configSchema } from "./shared/index";

const parsed = configSchema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  console.error(`Configuration error: ${problems}. See .env.example.`);
  process.exit(1);
}

console.log("domiciliarios-eje: configuration OK (bot not started)");
