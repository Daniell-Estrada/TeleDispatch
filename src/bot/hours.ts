import { ValidationError } from "../shared/auth";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const SHORT: Record<string, string> = {
  mon: "lun", tue: "mar", wed: "mie", thu: "jue", fri: "vie", sat: "sab", sun: "dom",
};
const ALIASES: Record<string, (typeof DAYS)[number]> = {
  lun: "mon", lunes: "mon", mar: "tue", martes: "tue", mie: "wed", miercoles: "wed",
  jue: "thu", jueves: "thu", vie: "fri", viernes: "fri", sab: "sat", sabado: "sat",
  dom: "sun", domingo: "sun",
};
const RANGE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
const EXAMPLE = "Por ejemplo: lun-vie 08:00-18:00, sab 09:00-13:00 (también sirve 'todos 08:00-18:00')";

function fail(): never {
  throw new ValidationError(`Horario no válido. ${EXAMPLE}`);
}

function dayKey(word: string): (typeof DAYS)[number] {
  const key = ALIASES[word.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()];
  return key ?? fail();
}

/** Parses "lun-vie 08:00-18:00, sab 09:00-13:00" (or a raw JSON object) into the stored shape. */
export function parseHours(input: string): Record<string, string> {
  const text = input.trim();
  if (text.startsWith("{")) {
    const raw = JSON.parse(text) as Record<string, unknown>;
    for (const [day, range] of Object.entries(raw)) {
      if (!(DAYS as readonly string[]).includes(day) || typeof range !== "string" || !RANGE.test(range)) fail();
    }
    return raw as Record<string, string>;
  }
  const result: Record<string, string> = {};
  const segments = text.split(/[,;\n]+/).map((segment) => segment.trim()).filter(Boolean);
  if (segments.length === 0) fail();
  for (const segment of segments) {
    const [days, range, ...rest] = segment.split(/\s+/);
    if (!days || !range || rest.length > 0 || !RANGE.test(range)) fail();
    const [open, close] = range.split("-");
    if (open! >= close!) throw new ValidationError("La hora de cierre debe ser posterior a la de apertura");
    const [from, to = from] = days.split("-");
    const start = from === "todos" ? 0 : DAYS.indexOf(dayKey(from!));
    const end = from === "todos" ? 6 : DAYS.indexOf(dayKey(to!));
    if (start > end) fail();
    for (let day = start; day <= end; day++) result[DAYS[day]!] = range;
  }
  return result;
}

/** Human-readable schedule, merging consecutive days that share the same hours. */
export function formatHours(hours: Record<string, unknown>): string {
  const known = DAYS.filter((day) => day in hours);
  const extra = Object.keys(hours).filter((key) => !(DAYS as readonly string[]).includes(key));
  const parts: string[] = [];
  for (let i = 0; i < known.length; ) {
    let j = i;
    while (j + 1 < known.length && DAYS.indexOf(known[j + 1]!) === DAYS.indexOf(known[j]!) + 1 && hours[known[j + 1]!] === hours[known[i]!]) j++;
    const label = i === j ? SHORT[known[i]!] : `${SHORT[known[i]!]}-${SHORT[known[j]!]}`;
    parts.push(`${label} ${String(hours[known[i]!])}`);
    i = j + 1;
  }
  for (const key of extra) parts.push(`${key} ${String(hours[key])}`);
  return parts.length === 0 ? "-" : parts.join(", ");
}
