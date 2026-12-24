import { expect, it } from "vitest";
import { addDefect, buildModel, closeDefects, etopsStatus, extendHil, faultByCode, hilDue, longOpen, matchFault, melDeadline, openIndex, overdue, pickFault, remarksLine } from "../src/defects";

const mem = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), m };
};
const ac = { id: 7, fleetId: 1, registration: "PK-GFF" };

it("repair intervals count from the day after discovery (THM I-6)", () => {
  const t = new Date("2026-12-24T13:00:00Z");
  expect(melDeadline("C", t)!.toISOString()).toBe("2027-01-03T23:59:00.000Z");
  expect(melDeadline("B", t)!.toISOString()).toBe("2026-12-27T23:59:00.000Z");
  expect(melDeadline("NOGO", t)).toBeUndefined();
  expect(melDeadline("NAI", t)).toBeUndefined();
});

it("AML write-up → HIL → closing slip, CML numbering, auto and staff closure", async () => {
  const s = mem();
  const now = new Date("2026-12-24T10:00:00Z");
  const { defect, open } = await addDefect(s, faultByCode("49-01")!, ac, { reportedBy: { name: "IJV0001 TEST", via: "web" }, now, description: "apu no start", station: "CGK", flight: "GA402" });
  expect(defect).toMatchObject({ ref: "GFF-AML-0100", log: "AML", seq: "00", fic: "4910", subject: "AIRBORNE AUXILIARY POWER", complaint: "APU NO START", status: "hil", cat: "C", etops: true });
  expect(defect.hil).toMatchObject({ no: 1, due: "2027-01-03T23:59:00.000Z" });
  expect(defect.action).toBe("DUE TO NIL SPARE THIS ITEM TRANSFERRED TO HIL, REFER TO MEL ITEM 49-01 CAT 'C'. MAINT. PROC. PERFORMED: APU DEACTIVATED, FIRE BOTTLE CHECKED.");
  expect(remarksLine(open, "A333")).toContain("ETOPS STATUS DOWN GRADE (NE)");
  expect(etopsStatus("A333", open)).toBe("NE");
  expect(etopsStatus("B738", open)).toBeNull();
  const lav = await addDefect(s, faultByCode("38-01")!, ac, { reportedBy: { name: "x", via: "discord" }, now });
  expect(lav.defect).toMatchObject({ ref: "GFF-CML-01C00", seq: "C00", log: "CML", hil: { no: 2 } });
  expect(await closeDefects(s, { now: new Date("2026-12-24T12:00:00Z") })).toEqual([]);
  const r = await closeDefects(s, { now: new Date("2026-12-24T23:00:00Z") }); // lav 12 h
  const c = r[0]!.closed[0]!;
  expect(c).toMatchObject({ status: "closed", closeRef: "GFF-CML-01C01", auth: "SIM-AUTO" });
  expect(c.rectification).toBe("REPLACED LAVATORY FLUSH CONTROL UNIT. OPERATIONAL CHECK FOUND SATISFACTORY. REF. AMM 38-30-00. HIL SEQ C00/241226 CLOSED.");
  expect(Object.keys(await openIndex(s))).toEqual(["GFF-AML-0100"]);
  const st = await closeDefects(s, { ref: "GFF-AML-0100" });
  expect(st[0]!.closed[0]!).toMatchObject({ auth: "MCC", closeRef: "GFF-AML-0101" });
});

it("HIL extension: Cat B/C only, once, to the maximum repair interval; overdue detection", async () => {
  const s = mem();
  const now = new Date("2026-12-24T10:00:00Z");
  const { defect } = await addDefect(s, faultByCode("33-01")!, ac, { reportedBy: { name: "x", via: "web" }, now });
  const r = await extendHil(s, defect.ref, now);
  expect("defect" in r ? hilDue(r.defect!) : null).toBe("2027-01-13T23:59:00.000Z");
  expect(await extendHil(s, defect.ref, now)).toEqual({ error: "already extended once (maximum)" });
  const d = await addDefect(s, faultByCode("31-01")!, ac, { reportedBy: { name: "x", via: "web" }, now });
  expect(await extendHil(s, d.defect.ref, now)).toEqual({ error: "only Cat B and C items may be extended" });
  expect(overdue(await openIndex(s), new Date("2027-01-14T00:00:00Z")).map(([ref]) => ref)).toEqual([defect.ref]);
});

it("repeat discrepancy: same fault within 30 days of closure (THM I-10)", async () => {
  const s = mem();
  const t0 = new Date("2026-12-01T10:00:00Z");
  const a = await addDefect(s, faultByCode("21-01")!, ac, { reportedBy: { name: "x", via: "web" }, now: t0 });
  await closeDefects(s, { ref: a.defect.ref, now: new Date("2026-12-02T10:00:00Z") });
  const b = await addDefect(s, faultByCode("21-01")!, ac, { reportedBy: { name: "x", via: "web" }, now: new Date("2026-12-20T10:00:00Z") });
  expect(b.defect.repeat).toContain("REPEAT DISCREPANCY");
  expect(Date.parse(b.defect.repairDue) - Date.parse(b.defect.reportedAt)).toBe(36 * 3600_000); // 24 h × 1.5
  expect(longOpen(b.defect, Date.parse("2027-01-06T10:00:00Z"))).toBe(true);
});

it("NO-GO faults are open (AOG), not on the HIL", async () => {
  const { defect } = await addDefect(mem(), faultByCode("32-01")!, ac, { reportedBy: { name: "x", via: "web" } });
  expect(defect.status).toBe("open");
  expect(defect.hil).toBeUndefined();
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

it("elaborate ATA: other write-ups for any chapter/section and 4-digit FIC matching", async () => {
  const { otherFault } = await import("../src/defects");
  const { ATA, ataSection } = await import("../src/ata");
  expect(ATA.length).toBeGreaterThan(40);
  expect(ataSection(21, "50")).toBe("Cooling (packs)");
  expect(faultByCode("O-78-30")).toMatchObject({ fic: "7830", log: "AML", title: "Exhaust: Thrust reverser (other)" });
  expect(faultByCode("O-25-40")).toMatchObject({ log: "CML", cat: "NAI" });
  expect(faultByCode("O-53-10")!.cat).toBe("NOGO");
  expect(otherFault(99)).toBeUndefined();
  expect(matchFault("7830", "THRUST REVERSER UNLOCKED MSG")!.code).toBe("78-01");
  expect(matchFault("3340", "landing light burnt out")!.code).toBe("33-01"); // section hit falls back to chapter keywords
  expect(matchFault("2197", "something odd")!.code).toBe("O-21-00");
  expect(matchFault("", "APU auto shutdown in flight")!.code).toBe("49-01");
});
