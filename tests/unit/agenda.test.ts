import { describe, expect, it } from "vitest";
import { buildAgenda, type RawAgenda } from "@/lib/services/agenda";

const CONGRESO = "6b117fe2c742b5bf269d8226";
const at = (day: number, room: string, title: string, subRooms: string[] = []) => ({
  _id: title,
  title,
  room,
  startDateTime: `2027-04-${day}T14:00:00.000Z`,
  endDateTime: `2027-04-${day}T15:00:00.000Z`,
  subSessions: subRooms.map((r, i) => ({ _id: `${title}-${i}`, title: `${title} ${i}`, room: r, startDateTime: `2027-04-${day}T14:00:00.000Z` })),
});

const raw: RawAgenda = {
  sessions: [
    at(22, "", "Acreditaciones"),
    at(22, "Salón JH 1", "Taller JH 1", ["Salón JH 1"]),
    at(22, "Salón 1 - Congreso", "Taller Hematología", ["Salón 1 - Congreso"]),
    at(22, "Salón 2 - Cumbre Iberoamericana", "Cumbre"),
    at(23, "Salón JH 1", "Inmunohematología"),
    at(23, "Planta baja", "Acreditaciones día 2"),
    at(23, "Salón 1 - Congreso", "Leucemia"),
    at(23, "Salón 2 - Congreso", "Mieloma"),
    at(23, "Salón JH 1 y JH 2", "Trasplante"),
    at(23, "Salón 1 y Salón 2 - Congreso", "Linfomas B"),
    at(24, "Salón 1", "Waldenström"),
    at(24, "Salón 2", "Linfomas T"),
    at(24, "Salón 9 de Julio (1° piso)", "Academy Day"),
  ],
};

describe("buildAgenda", () => {
  it("el día 1 del congreso solo muestra Salón 1 y Salón 2, con su nombre público", () => {
    const [day1] = buildAgenda(raw, CONGRESO).days;
    expect(day1!.rooms).toEqual(["Salón 1 - Congreso Nacional", "Salón 2 - Cumbre Iberoamericana"]);
    expect(day1!.sessions.map((s) => s.title)).toEqual(["Acreditaciones", "Taller Hematología", "Cumbre"]);
    expect(day1!.sessions[1]!.subSessions.map((s) => s.room)).toEqual(["Salón 1 - Congreso Nacional"]);
  });

  it("los días 2 y 3 solo muestran Salón 1 y Salón 2", () => {
    const [, day2, day3] = buildAgenda(raw, CONGRESO).days;
    const both = ["Salón 1 - Congreso Nacional", "Salón 2 - Congreso Nacional"];
    expect(day2!.rooms).toEqual(both);
    expect(day3!.rooms).toEqual(both);
    expect(day2!.sessions.map((s) => s.title)).toEqual(["Acreditaciones día 2", "Leucemia", "Mieloma", "Linfomas B"]);
    expect(day3!.sessions.map((s) => s.title)).toEqual(["Waldenström", "Linfomas T"]);
  });

  it("las sesiones conjuntas pertenecen a los dos salones y las generales a ninguno", () => {
    const sessions = buildAgenda(raw, CONGRESO).days[1]!.sessions;
    expect(sessions.find((s) => s.title === "Linfomas B")).toMatchObject({ room: "Salón 1 y Salón 2", rooms: ["Salón 1 - Congreso Nacional", "Salón 2 - Congreso Nacional"] });
    expect(sessions.find((s) => s.title === "Acreditaciones día 2")).toMatchObject({ room: "Planta baja", rooms: [] });
  });

  it("en otros eventos no oculta nada y cada día lista solo sus salones", () => {
    const [day1, , day3] = buildAgenda(raw, "0".repeat(24)).days;
    expect(day1!.rooms).toHaveLength(3);
    expect(day3!.rooms).toEqual(["Salón 1", "Salón 2", "Salón 9 de Julio (1° piso)"]);
  });
});
