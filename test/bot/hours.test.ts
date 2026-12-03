import { describe, expect, test } from "bun:test";
import { formatHours, parseHours } from "../../src/bot/hours";

describe("business hours text", () => {
  test("parses day ranges and single days", () => {
    expect(parseHours("lun-vie 08:00-18:00, sab 09:00-13:00")).toEqual({
      mon: "08:00-18:00", tue: "08:00-18:00", wed: "08:00-18:00", thu: "08:00-18:00", fri: "08:00-18:00", sat: "09:00-13:00",
    });
  });

  test("accepts accents, uppercase, newlines and 'todos'", () => {
    expect(parseHours("Miércoles 10:00-12:00\ntodos 08:00-09:00").sun).toBe("08:00-09:00");
    expect(parseHours("MIÉ 10:00-12:00").wed).toBe("10:00-12:00");
  });

  test("keeps accepting the old JSON form", () => {
    expect(parseHours('{"mon": "08:00-18:00"}')).toEqual({ mon: "08:00-18:00" });
  });

  test("rejects malformed input with an example", () => {
    for (const bad of ["", "lunes", "lun 8-18", "lun 25:00-26:00", "vie-lun 08:00-18:00", "xyz 08:00-18:00"]) {
      expect(() => parseHours(bad)).toThrow(/Horario no válido/);
    }
    expect(() => parseHours("lun 18:00-08:00")).toThrow(/posterior/);
  });

  test("formats merging consecutive days with equal hours", () => {
    const hours = parseHours("lun-vie 08:00-18:00, sab 09:00-13:00");
    expect(formatHours(hours)).toBe("lun-vie 08:00-18:00, sab 09:00-13:00");
    expect(formatHours({})).toBe("-");
    expect(formatHours({ mon: "08:00-18:00", wed: "08:00-18:00" })).toBe("lun 08:00-18:00, mie 08:00-18:00");
  });
});

describe("raw JSON hours", () => {
  test("is validated like the text form", () => {
    expect(() => parseHours('{"funday": "08:00-18:00"}')).toThrow(/Horario no válido/);
    expect(() => parseHours('{"mon": 8}')).toThrow(/Horario no válido/);
    expect(() => parseHours('{"mon": "8-18"}')).toThrow(/Horario no válido/);
  });
});
