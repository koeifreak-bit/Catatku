import { expect, it } from "vitest";
import { bbnPages, OPERATORS, renderBbnPage } from "../src/afml-bbn";
import { addDefect, closeDefects, faultByCode } from "../src/defects";

const mem = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v) };
};
const ac = { id: 9, fleetId: 29608, registration: "PK-BBF", hex: "", fleetCode: "B738", fleetName: "Sriwijaya Air B737-800NG" };
const op = OPERATORS[29608]!;

it("builds one TM-001 page per sector with preflight release, write-ups, closures, components and fuel", async () => {
  const s = mem();
  const { defect } = await addDefect(s, faultByCode("49-01")!, ac, { reportedBy: { name: "IJV0008 ZULFACHRI HARAHAP", via: "web" }, flight: "SJ182", station: "PNK", now: new Date("2026-12-27T03:10:00Z") });
  const closed = (await closeDefects(s, { ref: defect.ref, now: new Date("2026-12-27T21:30:00Z") }))[0]!.closed;
  const items = [closed[0]!];
  const sectors = [
    { pirepId: 4250002, flight: "SJ183", from: "CGK", to: "PNK", offBlocks: "2026-12-27T22:30:00Z", onBlocks: "2026-12-28T00:05:00Z", takeoff: "2026-12-27T22:45:00Z", landing: "2026-12-27T23:55:00Z", blockSec: 5700, flightSec: 4200, pilot: "Zulfachri Harahap", fuelTakeoffKg: 6000, fuelLandingKg: 3300 },
    { pirepId: 4250001, flight: "SJ182", from: "PNK", to: "CGK", offBlocks: "2026-12-27T01:00:00Z", onBlocks: "2026-12-27T02:50:00Z", blockSec: 6600, flightSec: 5400, pilot: "Zulfachri Harahap", fuelTakeoffKg: 6400, fuelLandingKg: 3500 },
  ];
  const pages = bbnPages(ac, op, sectors, items);
  expect(pages.map((p) => [p.pageNo, p.prevNo, p.date])).toEqual([["250002", "250001", "271226"], ["250001", "", "271226"]]);
  // newest page: preflight (M), NIL crew entry (O), APU closure (M) with component change and fuel uplift
  expect(pages[0]!.items.map((i) => [i.om, i.description[0]])).toEqual([["M", "~ MAINTENANCE ~"], ["O", "NIL"], ["M", "REF HIL NO 1: APU INOPERATIVE"]]);
  expect(pages[0]!.items[0]!.action[0]).toBe("REF T/C NO: B737-PFC R06");
  expect(pages[0]!.components[0]!.part).toBe("APU STARTER GENERATOR");
  expect(pages[0]!.fuel).toMatchObject({ arrival: "3500 KG", after: "6200 KG", addedL: "3413 LTR", sg: "0.791" });
  // older page carries the crew write-up of SJ182
  expect(pages[1]!.items.map((i) => [i.om, i.ata])).toEqual([["M", "—"], ["O", "49-10"]]);
  const html = renderBbnPage(ac, op, pages[0]!);
  expect(html).toContain("AIRCRAFT FLIGHT &amp; MAINTENANCE LOG");
  expect(html).toContain("Captain acceptance");
  expect(html).toContain("APU STARTER GENERATOR");
});
