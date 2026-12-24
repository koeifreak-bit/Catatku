import { expect, it } from "vitest";
import { emptyState } from "../src/aog";
import { buildAfl, renderAfl, type AflInput } from "../src/afl";
import { AOG_CONFIG, MX_CONFIG } from "../src/maintenance-config";
import { buildRows } from "../src/status-page";
import type { Result } from "../src/process";

const now = Date.parse("2026-12-20T12:00:00Z");
const ac = { id: 7, fleetId: 19438, registration: "PK-GFF", hex: "8a023e", fleetCode: "B738", fleetName: "Boeing 737-8U3" };
const pirep = (id: number, o: Record<string, unknown> = {}) => ({
  id, status: "accepted", type: "flight", callsign: `GIA${id}`, bonus_sum: 0, aircraft_id: 7, pilot_id: 99,
  departure_airport_id: 1, arrival_airport_id: 2, off_blocks_time: "2026-12-19T01:00:00Z", on_blocks_time: "2026-12-19T03:10:00Z",
  block_length: 7800, flight_length: 7200, fuel_used: 5321, landing_rate: -180, landing_g: 1.2, ...o,
});

function input(): AflInput {
  const st = emptyState();
  const mx = { id: 7, fleetId: 19438, since: { "A-check": { hours: 45, cycles: 10 }, "C-check": { hours: 100, cycles: 80 } },
    history: [{ reason: "Hard landing inspection (-650 fpm / 1.3 g)", from: "2026-12-18T05:00:00Z", until: "2026-12-19T05:00:00Z", pirepId: 2, wasHidden: false, applied: true }] };
  const results = new Map<number, Result>([
    [1, { pirepId: 1, callsign: "GIA1", outcome: "scored", dryRun: false, at: "", runway: "RW25L",
      score: { distM: 350, tdzEndM: 922.5, pairs: 6, points: 100, label: "Perfect", action: "none" } as never,
      pilot: { name: "Test Pilot", username: "IJV1" } } as Result],
    [3, { pirepId: 3, callsign: "GIA3", outcome: "scored", dryRun: false, at: "", scores: [{ name: "Tail Strike", points: -100 }] } as Result],
  ]);
  return {
    aircraft: ac, row: buildRows([ac], new Map([[7, mx]]), st, MX_CONFIG, AOG_CONFIG, now)[0]!,
    pireps: [pirep(1), pirep(2, { landing_rate: -650, landing_g: 1.3 }), pirep(3), pirep(4, { status: "rejected", landing_rate: -900 })] as never,
    results, airports: { "1": "WIII", "2": "WADD" }, pilots: { "99": "Fallback Name" }, mx, aog: st, aogLog: [], mxCfg: MX_CONFIG,
    live: true, lastPoll: null, now,
  };
}

it("builds sectors, technical log items and totals", () => {
  const { sectors, defects, totals, history } = buildAfl(input());
  expect(sectors.map((s) => [s.flight, s.from, s.to, s.pilot])).toEqual([
    ["GIA1", "WIII", "WADD", "Test Pilot"], ["GIA2", "WIII", "WADD", "Fallback Name"],
    ["GIA3", "WIII", "WADD", "Fallback Name"], ["GIA4", "WIII", "WADD", "Fallback Name"],
  ]);
  expect(sectors[0]!.tdz).toBe("350 m · Perfect");
  // hard landing (linked to its maintenance period, closed), tail strike; the rejected PIREP's -900 fpm is ignored
  expect(defects.map((d) => [d.ref, d.category, d.open])).toEqual([["TL-2-1", "Landing", false], ["TL-3-1", "Structural", false]]);
  expect(defects[0]!.action).toContain("Hard landing inspection");
  expect(totals).toEqual({ sectors: 3, blockSec: 23400, flightSec: 21600, fuelKg: 15963 });
  expect(history).toHaveLength(1);
});

it("renders the e-AFL page", () => {
  const html = renderAfl(input());
  expect(html).toContain("Aircraft Flight &amp; Technical Log");
  expect(html).toContain("Released to service");
  expect(html).toContain("TL-3-1");
  expect(html).toContain("vamsys.io/orwell/flight-centre/pireps/1/review");
  expect(html).toContain('action="/afl/PK-GFF/defect"');
});
