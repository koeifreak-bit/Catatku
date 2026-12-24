/**
 * Aircraft serviceability telex (format of the MCC "AIRCRAFT SERVICEABILITY PERIOD" message):
 * serviceable aircraft per type for the next 14 days, aircraft to save FH/FC before their next check,
 * and planned maintenance / grounded aircraft per type. Built from the sim state (maintenance periods,
 * AOG, NO-GO defects, A/C-check counters).
 */
import type { AogState, TrackedAircraft } from "./aog";
import { AUTO_AOG_NOTE_PREFIX } from "./auto-aog";
import type { Defect } from "./defects";
import type { AircraftState, MxConfig } from "./maintenance";

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY = 86_400_000;

const dd = (d: Date) => String(d.getUTCDate()).padStart(2, "0");
const ddmmmyy = (d: Date) => `${dd(d)}${MON[d.getUTCMonth()]}${String(d.getUTCFullYear()).slice(2)}`;
const hhmm = (d: Date) => `${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}`;

/** "24(1300Z)-25(1300Z)DEC", "28DEC(0600Z)-03JAN27(0600Z)", open-ended "SINCE 09NOV26". */
export function period(from: Date, until?: Date | null): string {
  if (!until) return `SINCE ${ddmmmyy(from)}`;
  const sameMonth = from.getUTCMonth() === until.getUTCMonth() && from.getUTCFullYear() === until.getUTCFullYear();
  const yr = until.getUTCFullYear() !== from.getUTCFullYear() ? String(until.getUTCFullYear()).slice(2) : "";
  return sameMonth
    ? `${dd(from)}(${hhmm(from)}Z)-${dd(until)}(${hhmm(until)}Z)${MON[from.getUTCMonth()]}`
    : `${dd(from)}${MON[from.getUTCMonth()]}(${hhmm(from)}Z)-${dd(until)}${MON[until.getUTCMonth()]}${yr}(${hhmm(until)}Z)`;
}

interface Block {
  aircraftId: number;
  from: Date;
  until: Date | null;
  reason: string;
  station?: string | null;
  grounded: boolean;
}

export interface TelexInput {
  aircraft: TrackedAircraft[];
  mx: Map<number, AircraftState>;
  aog: AogState;
  defects: Defect[];
  mxCfg: MxConfig;
  now?: Date;
  /** Message serial number (e.g. day of year). */
  serial?: number;
}

const up = (s: string) => s.toUpperCase().replace(/\s+/g, " ").trim();

export function blocks(i: TelexInput): Block[] {
  const out: Block[] = [];
  for (const a of i.aircraft) {
    const m = i.mx.get(a.id)?.inMx;
    if (m) out.push({ aircraftId: a.id, from: new Date(m.from), until: new Date(m.until), reason: up(m.reason), grounded: false });
    const g = i.aog.aog[String(a.id)];
    if (g) {
      const incident = g.note?.startsWith(AUTO_AOG_NOTE_PREFIX);
      const reason = g.manual
        ? incident
          ? up(g.note!.slice(AUTO_AOG_NOTE_PREFIX.length))
          : up(g.note ? `PARKED - ${g.note}` : "PARKED BY MCC")
        : `REAL A/C NOT FLOWN SINCE ${ddmmmyy(new Date(g.lastFlown))}`;
      out.push({ aircraftId: a.id, from: new Date(g.since), until: g.until ? new Date(g.until) : null, reason, grounded: !g.until });
    }
  }
  for (const d of i.defects) {
    if (d.status !== "open") continue; // NO-GO items (HIL items fly)
    // The incident AOG of a NO-GO item is already listed above; only add when it isn't.
    if (out.some((b) => b.aircraftId === d.aircraftId && b.reason.includes(d.ref.toUpperCase()))) continue;
    out.push({ aircraftId: d.aircraftId, from: new Date(d.reportedAt), until: new Date(d.repairDue), reason: up(`${d.title} (${d.log} ${d.seq})`), station: d.station, grounded: false });
  }
  return out;
}

export function serviceabilityTelex(i: TelexInput): string {
  const now = i.now ?? new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const days = Array.from({ length: 14 }, (_, k) => new Date(start.getTime() + k * DAY));
  const types = [...new Set(i.aircraft.map((a) => a.fleetCode ?? String(a.fleetId)))].sort();
  const byType = new Map(types.map((t) => [t, i.aircraft.filter((a) => (a.fleetCode ?? String(a.fleetId)) === t)]));
  const bl = blocks(i);
  const reg = new Map(i.aircraft.map((a) => [a.id, a.registration.replace(/^PK-/, "")]));

  const lines: string[] = [];
  const serial = i.serial ?? Math.floor((now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 0)) / DAY);
  lines.push(`QU CGKMOIJ CGKOPIJ CGKDSIJ`);
  lines.push(`.CGKMLIJ ${dd(now)}${hhmm(now)}`);
  lines.push(`IJVML/TX/${String(serial).padStart(3, "0")}/${now.getUTCFullYear()}`);
  lines.push(`SUBJ AIRCRAFT SERVICEABILITY PERIOD ${ddmmmyy(days[0]!)}-${ddmmmyy(days[13]!)}`);
  const w = Math.max(5, ...types.map((t) => t.length + 1));
  lines.push(" ".repeat(13) + types.map((t) => t.padEnd(w)).join(""));
  for (const d of days) {
    const noon = d.getTime() + DAY / 2;
    const cells = types.map((t) => {
      const fleet = byType.get(t)!;
      const down = new Set(bl.filter((b) => b.from.getTime() <= noon && (!b.until || b.until.getTime() > noon)).map((b) => b.aircraftId));
      return String(fleet.filter((a) => !down.has(a.id)).length).padEnd(w);
    });
    lines.push(`${DOW[d.getUTCDay()]}/${dd(d)}${MON[d.getUTCMonth()]}`.padEnd(13) + cells.join(""));
  }

  // Aircraft close to their next check: save flight hours / cycles.
  lines.push("______________________________");
  const save: string[] = [];
  for (const a of i.aircraft) {
    const m = i.mx.get(a.id);
    if (!m || m.inMx) continue;
    for (const c of i.mxCfg.checks) {
      const s = m.since[c.name] ?? { hours: 0, cycles: 0 };
      const remH = c.everyHours - s.hours;
      const remC = c.everyCycles - s.cycles;
      if (remH <= c.everyHours * 0.15 || remC <= c.everyCycles * 0.15) {
        const byHours = remH / c.everyHours <= remC / c.everyCycles;
        save.push(`${a.registration} PSE UTIL MAX ${byHours ? `${Math.max(2, Math.floor(remH / 2))}FH/DAY` : `${Math.max(1, Math.floor(remC / 2))}FC/DAY`} ${c.name.toUpperCase()} DUE IN ${Math.max(0, remH).toFixed(1)}FH/${Math.max(0, remC)}FC`);
        break;
      }
    }
  }
  if (save.length) {
    lines.push("PSE DO SAVING FLIGHT HRS/CYCLE FOR A/C BELOW:");
    save.forEach((s, k) => lines.push(`${k + 1}. ${s}`));
  } else lines.push("NIL A/C REQUIRE FLIGHT HRS/CYCLE SAVING");
  lines.push("______________________________");

  // Maintenance / grounded per type.
  types.forEach((t, k) => {
    const ids = new Set(byType.get(t)!.map((a) => a.id));
    const mine = bl.filter((b) => ids.has(b.aircraftId));
    const names = [...new Set(byType.get(t)!.map((a) => a.fleetName ?? ""))];
    const name = names.length === 1 ? names[0]! : "";
    lines.push(`${String(k + 1)}. ${t.padEnd(10)} ${up(name)}`.trimEnd());
    const planned = mine.filter((b) => !b.grounded).sort((a, b) => a.from.getTime() - b.from.getTime());
    const grounded = mine.filter((b) => b.grounded);
    if (!planned.length && !grounded.length) lines.push(`${" ".repeat(14)}NIL MTC`);
    for (const b of planned) lines.push(`${" ".repeat(14)}${period(b.from, b.until).padEnd(37)}${reg.get(b.aircraftId)} ${b.reason}${b.station ? ` | ${b.station}` : ""}`);
    if (grounded.length) {
      lines.push(`${" ".repeat(14)}GROUNDED`);
      const byReason = new Map<string, string[]>();
      for (const b of grounded) byReason.set(b.reason, [...(byReason.get(b.reason) ?? []), reg.get(b.aircraftId)!]);
      for (const [reason, regs] of byReason) lines.push(`${" ".repeat(14)}${regs.join(" ")} - ${reason}`);
    }
  });
  lines.push("PSE ADJST ACDLY");
  return lines.join("\n");
}
