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
