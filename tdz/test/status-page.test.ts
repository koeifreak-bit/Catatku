import { expect, it } from "vitest";
import { emptyState } from "../src/aog";
import { AOG_CONFIG, MX_CONFIG } from "../src/maintenance-config";
import { buildRows, renderPage } from "../src/status-page";

const now = Date.parse("2026-11-12T12:00:00Z");
const aircraft = [
  { id: 1, fleetId: 19438, registration: "PK-GFF", hex: "8a023e", fleetCode: "B738", fleetName: "Boeing 737-8U3" },
  { id: 2, fleetId: 19438, registration: "PK-GFG", hex: "8a023f", fleetCode: "B738", fleetName: "Boeing 737-8U3" },
  { id: 3, fleetId: 19512, registration: "PK-GLV", hex: "", fleetCode: "A320", fleetName: "Citilink A320-214" },
];

it("lists every aircraft with its status, problems first", () => {
  const st = emptyState();
  st.lastAirborne = { "1": "2026-11-12T10:00:00Z", "2": "2026-11-09T05:00:00Z" };
  st.seen = { "1": 1 };
  st.aog = { "2": { since: "2026-11-12T06:00:00Z", lastFlown: "2026-11-09T05:00:00Z", wasHidden: false, applied: true, registration: "PK-GFG", fleetId: 19438 } };
  const mx = new Map([[3, { id: 3, fleetId: 19512, since: { "A-check": { hours: 12, cycles: 8 } }, history: [], inMx: { reason: "Hard landing inspection (-650 fpm / 1.3 g)", from: "2026-11-12T08:00:00Z", until: "2026-11-13T08:00:00Z", wasHidden: false, applied: true } }]]);
  const rows = buildRows(aircraft, mx, st, MX_CONFIG, AOG_CONFIG, now);
  expect(rows.map((r) => [r.registration, r.status])).toEqual([["PK-GFG", "AOG"], ["PK-GLV", "Maintenance"], ["PK-GFF", "Available"]]);
  expect(rows[1]).toMatchObject({ nextCheck: "A-check in 38.0 h / 32 cycles", realLastFlown: "not tracked (no hex code)" });
  expect(rows[2]!.realLastFlown).toBe("2 h ago");
  expect(rows[0]!.realLastFlown).toBe("not seen yet (tracking since 2026-11-09 05:00Z)");
  const html = renderPage("t", rows, { live: true, lastPoll: "2026-11-12T11:45:00Z", aogDays: 3 }, "aog");
  expect(html).toContain("PK-GFF");
  expect(html).toContain('data-k="available">1<');
  expect(html).toContain('href="/afl/PK-GFF"');
  expect(html).toContain('data-act="park" data-reg="PK-GFF"');
  const mxHtml = renderPage("t", rows, { live: true, lastPoll: null, aogDays: 3 }, "maintenance");
  expect(mxHtml).toContain('data-act="release" data-id="3"');
});

it("Fleet View cards: dispatch status, priority, messages, last/live sector", async () => {
  const { boardItems } = await import("../src/status-page");
  const st = emptyState();
  const rows = buildRows(aircraft, new Map(), st, MX_CONFIG, AOG_CONFIG, now);
  const hil = { ref: "GFF-AML-0100", log: "AML", seq: "00", aircraftId: 1, fleetId: 19438, registration: "PK-GFF", code: "49-01", ata: 49, fic: "4910", subject: "AIRBORNE AUXILIARY POWER", title: "APU inoperative", complaint: "APU INOP", cat: "C", status: "hil", reportedAt: "2026-11-12T00:00:00Z", reportedBy: { name: "x", via: "web" }, repairDue: "2026-11-14T00:00:00Z", hil: { no: 1, issued: "2026-11-12T00:00:00Z", due: "2026-11-22T23:59:00Z" } } as const;
  const nogo = { ...hil, ref: "GFG-AML-0100", aircraftId: 2, registration: "PK-GFG", code: "32-01", ata: 32, title: "Brake wear limit reached", cat: "NOGO", status: "open", hil: undefined } as const;
  const items = boardItems(rows, new Map([[1, [hil as never]], [2, [nogo as never]]]), { "3": { cs: "CTV101", dep: "CGK", arr: "DPS", off: "2026-11-12T01:00:00Z", on: "2026-11-12T03:00:00Z" } }, new Map([["PK-GFF", { cs: "GIA402", dep: "CGK", arr: "DPS", phase: 5 }]]), now);
  expect(items.map((i) => [i.reg, i.dispatch, i.prio])).toEqual([["PK-GFG", "NOGO", "H"], ["PK-GFF", "GOIF", "M"], ["PK-GLV", null, "N"]]);
  expect(items[0]!.msgs[0]).toBe("32 - BRAKE WEAR LIMIT REACHED");
  expect(items[1]!.msgs[0]).toBe("49 - APU INOPERATIVE (MEL C)");
  expect(items[1]!.live).toMatchObject({ cs: "GIA402", phase: 5 });
  expect(items[2]!.last).toMatchObject({ cs: "CTV101" });
  expect(items.find((i) => i.reg === "PK-GLV")!.airline).toBe("CTV");
});
