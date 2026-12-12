/**
 * Verifies cloudflare/status-page.ts against every assertion from
 * koeifreak-bit/Catatku/tdz/test/status-page.test.ts using Node 24's built-in TS strip!
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

// Create a tiny temp stub for ./auto-aog so Node 24 can execute status-page.ts directly
const tmpDir = path.join(ROOT, ".verify-tmp");
fs.mkdirSync(tmpDir, { recursive: true });
fs.writeFileSync(path.join(tmpDir, "auto-aog.ts"), 'export const AUTO_AOG_NOTE_PREFIX = "[AUTO-AOG] ";\n');
fs.writeFileSync(path.join(tmpDir, "aog.ts"), "export type AogConfig = any; export type AogState = any; export type TrackedAircraft = any;\n");
fs.writeFileSync(path.join(tmpDir, "maintenance.ts"), "export type AircraftState = any; export type MxConfig = any;\n");

// Copy status-page.ts and adjust relative .ts specifiers for Node ESM
let src = fs.readFileSync(path.join(ROOT, "cloudflare", "status-page.ts"), "utf8");
src = src
  .replace('from "./aog"', 'from "./aog.ts"')
  .replace('from "./maintenance"', 'from "./maintenance.ts"')
  .replace('from "./auto-aog"', 'from "./auto-aog.ts"');
fs.writeFileSync(path.join(tmpDir, "status-page.ts"), src);

const { buildRows, renderPage } = await import(`file://${path.join(tmpDir, "status-page.ts").replace(/\\/g, "/")}`);

const now = Date.parse("2026-11-12T12:00:00Z");
const aircraft = [
  { id: 1, fleetId: 19438, registration: "PK-GFF", hex: "8a023e", fleetCode: "B738", fleetName: "Boeing 737-8U3" },
  { id: 2, fleetId: 19438, registration: "PK-GFG", hex: "8a023f", fleetCode: "B738", fleetName: "Boeing 737-8U3" },
  { id: 3, fleetId: 19512, registration: "PK-GLV", hex: "", fleetCode: "A320", fleetName: "Citilink A320-214" },
];
const st = {
  lastAirborne: { "1": "2026-11-12T10:00:00Z", "2": "2026-11-09T05:00:00Z" },
  seen: { "1": 1 },
  aog: {
    "2": {
      since: "2026-11-12T06:00:00Z",
      lastFlown: "2026-11-09T05:00:00Z",
      wasHidden: false,
      applied: true,
      registration: "PK-GFG",
      fleetId: 19438,
    },
  },
  feedHealthySince: "2026-11-09T05:00:00Z",
};
const mx = new Map([
  [
    3,
    {
      id: 3,
      fleetId: 19512,
      since: { "A-check": { hours: 12, cycles: 8 } },
      history: [],
      inMx: {
        reason: "Hard landing inspection (-650 fpm / 1.3 g)",
        from: "2026-11-12T08:00:00Z",
        until: "2026-11-13T08:00:00Z",
        wasHidden: false,
        applied: true,
      },
    },
  ],
]);
const mxCfg = { checks: [{ name: "A-check", everyHours: 50, everyCycles: 40 }] };
const aogCfg = { idleDays: 3 };

const rows = buildRows(aircraft, mx, st, mxCfg, aogCfg, now);
assert.deepEqual(
  rows.map((r) => [r.registration, r.status]),
  [
    ["PK-GFG", "AOG"],
    ["PK-GLV", "Maintenance"],
    ["PK-GFF", "Available"],
  ]
);
assert.equal(rows[1].nextCheck, "A-check in 38.0 h / 32 cycles");
assert.equal(rows[1].realLastFlown, "not tracked (no hex code)");
assert.equal(rows[2].realLastFlown, "2 h ago");
assert.equal(rows[0].realLastFlown, "not seen yet (tracking since 2026-11-09 05:00Z)");

const html = renderPage("t", rows, { live: true, lastPoll: "2026-11-12T11:45:00Z", aogDays: 3 }, "aog");
assert.ok(html.includes("PK-GFF"), "HTML should include PK-GFF");
assert.ok(html.includes("<b>1</b>available"), "HTML should include <b>1</b>available");
assert.ok(html.includes('data-act="park" data-reg="PK-GFF"'), "HTML should include park button data-act");
assert.ok(html.includes('split(/[\\s,;]+/)'), "Bulk park regex must properly escape \\s");

const mxHtml = renderPage("t", rows, { live: true, lastPoll: null, aogDays: 3 }, "maintenance");
assert.ok(mxHtml.includes('data-act="release" data-id="3"'), "MX HTML should include release button data-act");

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log("ALL UPSTREAM status-page.test.ts ASSERTIONS PASSED!");
