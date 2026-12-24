import { expect, it } from "vitest";
import { emptyState } from "../src/aog";
import { MX_CONFIG } from "../src/maintenance-config";
import { period, serviceabilityTelex } from "../src/telex";

it("formats periods like the MCC telex", () => {
  expect(period(new Date("2026-12-24T12:00:00Z"), new Date("2026-12-25T12:00:00Z"))).toBe("24(1200Z)-25(1200Z)DEC");
  expect(period(new Date("2026-12-28T06:00:00Z"), new Date("2027-01-03T06:00:00Z"))).toBe("28DEC(0600Z)-03JAN27(0600Z)");
  expect(period(new Date("2026-11-09T05:00:00Z"), null)).toBe("SINCE 09NOV26");
});

it("builds the serviceability telex: per-type counts, saving list, maintenance and grounded", () => {
  const now = new Date("2026-12-24T13:57:00Z");
  const aircraft = [
    { id: 1, fleetId: 1, registration: "PK-GFA", hex: "a", fleetCode: "B738", fleetName: "Boeing 737-800" },
    { id: 2, fleetId: 1, registration: "PK-GFB", hex: "b", fleetCode: "B738", fleetName: "Boeing 737-800" },
    { id: 3, fleetId: 2, registration: "PK-GPZ", hex: "c", fleetCode: "A333", fleetName: "Airbus A330-300" },
  ];
  const st = emptyState();
  st.aog = { "3": { since: "2026-11-09T05:00:00Z", lastFlown: "2026-11-01T00:00:00Z", wasHidden: false, applied: true, registration: "PK-GPZ", fleetId: 2, manual: true, note: "WFU" } };
  const mx = new Map([
    [1, { id: 1, fleetId: 1, since: { "A-check": { hours: 0, cycles: 0 } }, history: [], inMx: { reason: "A-check", from: "2026-12-24T12:00:00Z", until: "2026-12-26T12:00:00Z", wasHidden: false, applied: true } }],
    [2, { id: 2, fleetId: 1, since: { "A-check": { hours: 46, cycles: 10 } }, history: [] }],
  ]);
  const t = serviceabilityTelex({ aircraft, mx, aog: st, defects: [], mxCfg: MX_CONFIG, now, serial: 358 });
  const lines = t.split("\n");
  expect(lines[2]).toBe("IJVML/TX/358/2026");
  expect(lines[3]).toBe("SUBJ AIRCRAFT SERVICEABILITY PERIOD 24DEC26-06JAN27");
  expect(lines[4]).toBe(" ".repeat(13) + "A333 B738 ");
  expect(lines[5]).toBe("THU/24DEC    0    1    ");
  expect(lines[7]).toBe("SAT/26DEC    0    2    ");
  expect(t).toContain("1. PK-GFB PSE UTIL MAX 2FH/DAY A-CHECK DUE IN 4.0FH/30FC");
  expect(t).toContain("GROUNDED\n              GPZ - PARKED - WFU");
  expect(t).toContain("24(1200Z)-26(1200Z)DEC               GFA A-CHECK");
  expect(t.endsWith("PSE ADJST ACDLY")).toBe(true);
});

import { entryState, parsePeriod, parseTelex } from "../src/telex";

const SAMPLE = `2B88FC RCVD 23DEC26 1357Z
CGKMOGA JKTCNGA
.CGKMLGA 231357
JKTML/TX/228/2026
SUBJ AIRCRAFT SERVICEABILITY PERIOD 24DEC26-06JAN27
             B773 A333  B738
THU/24DEC     5     8    46
______________________________
PSE DO SAVING FLIGHT HRS/CYCLE FOR A/C BELOW:
1. PK-GUE PSE UTIL MAX 6FH/DAY PLAN HANGAR IN 04 JAN 2027
______________________________
1. B773       DUAL CLASS FLEET
              21(NOON)SEP25-31JAN27                GII AD LONGERONG MOD + L/G CHANGE + SHORTAGE ENG | CGK
              31(NOON)DEC-01(NOOC)JAN27            GIC A CHECK | CGK
2. A333       CEO
              17NOV26-20JAN27                      GPV C CHECK + 12Y INSPECTION | CGK
              GROUNDED
              GPR GROUNDED - PREPARATION EARLY TERMINATION | CGK
3. A330       ALL ECONOMY FLEET
              NIL MTC D/T NOOPS
              GROUNDED
              GPA GPC - DUE MAINTENANCE + SHORTAGE ENGINE | CGK
4. A332       13OCT25-30DEC26                      GPM C01 CHECK + ENG CHANGE | CGK
5. B738       04-31JAN27                           GUE C05 CHECK + 12Y INSP + ADD JOB | CGK
PSE ADJST ACDLY`;

it("reads telex periods in Jakarta local time", () => {
  const issued = new Date("2026-12-23T13:57:00Z");
  expect(parsePeriod("24(NOON)-25(NOON)DEC", issued)).toEqual({ from: new Date("2026-12-24T05:00:00Z"), until: new Date("2026-12-25T05:00:00Z") });
  expect(parsePeriod("31(NOON)DEC-01(NOOC)JAN27", issued)).toEqual({ from: new Date("2026-12-31T05:00:00Z"), until: new Date("2027-01-01T05:00:00Z") });
  expect(parsePeriod("02APR-24JAN27", issued)!.from).toEqual(new Date("2026-04-01T17:00:00Z"));
  expect(parsePeriod("04-31JAN27", issued)).toEqual({ from: new Date("2027-01-03T17:00:00Z"), until: new Date("2027-01-31T17:00:00Z") });
  expect(parsePeriod("rubbish", issued)).toBeNull();
});

it("imports a real MCC serviceability telex", () => {
  const p = parseTelex(SAMPLE);
  expect(p.issued).toBe("2026-12-23T13:57:00.000Z");
  expect(p.ref).toBe("JKTML/TX/228/2026");
  expect(p.saving).toEqual(["PK-GUE PSE UTIL MAX 6FH/DAY PLAN HANGAR IN 04 JAN 2027"]);
  expect(p.skipped).toEqual([]);
  expect(p.entries.map((e) => [e.type, e.reg3, e.grounded, e.station])).toEqual([
    ["B773", "GII", false, "CGK"], ["B773", "GIC", false, "CGK"], ["A333", "GPV", false, "CGK"], ["A333", "GPR", true, "CGK"],
    ["A330", "GPA", true, "CGK"], ["A330", "GPC", true, "CGK"], ["A332", "GPM", false, "CGK"], ["B738", "GUE", false, "CGK"],
  ]);
  expect(p.entries[2]).toMatchObject({ reason: "C CHECK + 12Y INSPECTION", from: "2026-11-16T17:00:00.000Z", until: "2027-01-20T17:00:00.000Z" });
  expect(p.entries[3]!.reason).toBe("PREPARATION EARLY TERMINATION");
  const now = Date.parse("2026-12-24T12:00:00Z");
  expect(p.entries.map((e) => entryState(e, now))).toEqual(["active", "scheduled", "active", "active", "active", "active", "active", "scheduled"]);
});
