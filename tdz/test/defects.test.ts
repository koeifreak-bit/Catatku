import { expect, it } from "vitest";
import { addDefect, buildModel, closeDefects, faultByCode, matchFault, melDeadline, openIndex, pickFault, remarksLine } from "../src/defects";

const mem = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), m };
};
const ac = { id: 7, fleetId: 1, registration: "PK-GFF" };

it("MEL deadlines count from the day after discovery", () => {
  const t = new Date("2026-12-24T13:00:00Z");
  expect(melDeadline("C", t)!.toISOString()).toBe("2027-01-03T23:59:00.000Z");
  expect(melDeadline("B", t)!.toISOString()).toBe("2026-12-27T23:59:00.000Z");
  expect(melDeadline("NOGO", t)).toBeUndefined();
});

it("records, defers and auto-closes defects", async () => {
  const s = mem();
  const now = new Date("2026-12-24T10:00:00Z");
  const apu = faultByCode("49-01")!;
  const { defect, open } = await addDefect(s, apu, ac, { reportedBy: { name: "IJV0001 Test", via: "web" }, now, description: "APU no start" });
  expect(defect).toMatchObject({ ref: "PK-GFF/0001", status: "deferred", cat: "C", repairDue: "2026-12-26T10:00:00.000Z" });
  expect(remarksLine(open)).toContain("MEL 49-01 Cat C APU inoperative (Request GPU");
  const lav = await addDefect(s, faultByCode("38-01")!, ac, { reportedBy: { name: "x", via: "discord" }, now });
  expect(lav.defect.ref).toBe("PK-GFF/0002");
  // nothing due yet
  expect(await closeDefects(s, { now: new Date("2026-12-24T12:00:00Z") })).toEqual([]);
  // lavatory (12 h) due, APU (48 h) still open
  const r = await closeDefects(s, { now: new Date("2026-12-24T23:00:00Z") });
  expect(r[0]!.closed.map((d) => d.ref)).toEqual(["PK-GFF/0002"]);
  expect(r[0]!.closed[0]!.crs).toContain("Auto CRS");
  expect(Object.keys(await openIndex(s))).toEqual(["PK-GFF/0001"]);
  // staff closes the APU early
  const st = await closeDefects(s, { ref: "PK-GFF/0001" });
  expect(st[0]!.closed[0]!.crs).toBe("CRS by staff");
  expect(st[0]!.open).toEqual([]);
});

it("NO-GO faults are open (AOG), not deferred", async () => {
  const { defect } = await addDefect(mem(), faultByCode("32-01")!, ac, { reportedBy: { name: "x", via: "web" } });
  expect(defect.status).toBe("open");
  expect(defect.deadline).toBeUndefined();
});

it("imports real data into a per-type model and picks faults from it", () => {
  expect(matchFault("4910", "APU FAILED TO START")!.code).toBe("49-01");
  expect(matchFault("3840", "Aft lavatory toilet would not flush")!.code).toBe("38-01");
  expect(matchFault("33", "LH landing light inop")!.code).toBe("33-01");
  const csv = `Aircraft Model,JASC Code,Discrepancy\n737-800,4910,APU auto shutdown\n737-800,3840,"Lav flush, inop"\nA320-214,3340,landing light burnt out\n737-800,4910,APU no start\n`;
  const m = buildModel(csv, new Date("2026-12-24T00:00:00Z"));
  expect(m).toMatchObject({ records: 4, matched: 4 });
  expect(m.types["B738"]).toEqual({ n: 3, weights: { "49-01": 2, "38-01": 1 } });
  expect(m.types["A320"]!.weights).toEqual({ "33-01": 1 });
  // rand: first call decides "fault or not", second picks the fault
  const seq = (...v: number[]) => () => v.shift()!;
  expect(pickFault(m, "B738", seq(0.01, 0.1), 0.02)!.code).toBe("49-01");
  expect(pickFault(m, "B738", seq(0.01, 0.9), 0.02)!.code).toBe("38-01");
  expect(pickFault(m, "B738", seq(0.5, 0.1), 0.02)).toBeNull();
  expect(pickFault(m, "XXXX", seq(0.01, 0.1), 0.02)).not.toBeNull(); // falls back to all types
  expect(pickFault(null, "B738", seq(0.01, 0.1), 0.02)).toBeNull();
});

it("accepts pilot IDs however they are typed", async () => {
  const { normPilotId } = await import("../src/index");
  expect(["IJV0008", "ijv0008", "IJV 0008", "ijv 8", "IJV-0008", "IJV8", "8", "0008", " IJV0008 "].map(normPilotId)).toEqual(Array(9).fill("IJV0008"));
  expect(normPilotId("ijv-robot")).toBe("IJV-ROBOT");
  expect(normPilotId("IJV0383")).toBe("IJV0383");
});
