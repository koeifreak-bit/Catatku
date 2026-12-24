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
  /** Imported MCC telex entries matched to the fleet (scheduled ones are forecast). */
  plan?: { aircraftId?: number; from: string; until: string | null; reason: string; station: string | null }[];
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
      const telex = g.note?.startsWith("Auto AOG: MCC TELEX");
      const [telexReason, telexSta] = telex ? g.note!.slice("Auto AOG: MCC TELEX".length).split("|").map((x) => x.trim()) : [];
      if (telex) {
        out.push({ aircraftId: a.id, from: new Date(g.since), until: g.until ? new Date(g.until) : null, reason: up(telexReason ?? ""), station: telexSta || null, grounded: !g.until });
        continue;
      }
      const reason = g.manual
        ? incident
          ? up(g.note!.slice(AUTO_AOG_NOTE_PREFIX.length))
          : up(g.note ? `PARKED - ${g.note}` : "PARKED BY MCC")
        : `REAL A/C NOT FLOWN SINCE ${ddmmmyy(new Date(g.lastFlown))}`;
      out.push({ aircraftId: a.id, from: new Date(g.since), until: g.until ? new Date(g.until) : null, reason, grounded: !g.until });
    }
  }
  const nowMs = (i.now ?? new Date()).getTime();
  for (const e of i.plan ?? []) {
    if (!e.aircraftId || Date.parse(e.from) <= nowMs) continue; // active ones are already AOG above
    out.push({ aircraftId: e.aircraftId, from: new Date(e.from), until: e.until ? new Date(e.until) : null, reason: up(e.reason), station: e.station, grounded: !e.until });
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

// ---------------------------------------------------------------------------------------------
// Import of a real MCC serviceability telex → planned maintenance / grounded aircraft in the sim.

export interface TelexEntry {
  reg3: string;
  type: string;
  from: string;
  /** null = grounded without an end date. */
  until: string | null;
  reason: string;
  station: string | null;
  grounded: boolean;
  /** Source line, for the page. */
  line: string;
}

export interface ParsedTelex {
  issued: string;
  ref: string | null;
  entries: TelexEntry[];
  saving: string[];
  /** Lines that looked like entries but could not be read. */
  skipped: string[];
}

const WIB = 7 * 3600_000; // telex times are Jakarta local (UTC+7)
const MONTHS: Record<string, number> = Object.fromEntries(MON.map((m, i) => [m, i]));

interface DatePart {
  day: number;
  noon: boolean;
  mon?: number;
  yr?: number;
}

function datePart(s: string): DatePart | null {
  const m = s.trim().match(/^(\d{1,2})(?:\(([A-Z]+)\))?([A-Z]{3})?(\d{2})?(?:\(([A-Z]+)\))?$/);
  if (!m) return null;
  if (m[3] && MONTHS[m[3]] === undefined) return null;
  return { day: Number(m[1]), noon: Boolean((m[2] ?? m[5])?.startsWith("NOO")), ...(m[3] ? { mon: MONTHS[m[3]] } : {}), ...(m[4] ? { yr: 2000 + Number(m[4]) } : {}) };
}

/** Local date (WIB) → UTC ms. `endOfDay` for a date-only "until". */
const at = (y: number, mo: number, d: number, noon: boolean, endOfDay: boolean) =>
  Date.UTC(y, mo, d) + (noon ? 12 * 3600_000 : endOfDay ? 24 * 3600_000 : 0) - WIB;

/** Parse "24(NOON)-25(NOON)DEC", "17NOV26-20JAN27", "02APR-24JAN27", "04-31JAN27" relative to the telex date. */
export function parsePeriod(p: string, issued: Date): { from: Date; until: Date } | null {
  const [a, b] = p.split("-");
  if (!a || !b) return null;
  const A = datePart(a);
  const B = datePart(b);
  if (!A || !B) return null;
  const bMon = B.mon ?? A.mon;
  if (bMon === undefined) return null;
  // Year of the end date: as written, else the one that puts it nearest to the telex date.
  let bYr = B.yr ?? issued.getUTCFullYear();
  if (B.yr === undefined) {
    const cand = [bYr - 1, bYr, bYr + 1].map((y) => ({ y, d: Math.abs(Date.UTC(y, bMon, B.day) - issued.getTime()) }));
    bYr = cand.sort((x, y) => x.d - y.d)[0]!.y;
  }
  const aMon = A.mon ?? bMon;
  let aYr = A.yr ?? bYr;
  if (A.yr === undefined && Date.UTC(aYr, aMon, A.day) > Date.UTC(bYr, bMon, B.day)) aYr -= 1;
  const from = new Date(at(aYr, aMon, A.day, A.noon, false));
  const until = new Date(at(bYr, bMon, B.day, B.noon, true));
  return until > from ? { from, until } : null;
}

export function parseTelex(text: string, now = new Date()): ParsedTelex {
  const lines = text.replace(/\r/g, "").split("\n");
  const rcvd = text.match(/RCVD\s+(\d{2})([A-Z]{3})(\d{2})\s+(\d{2})(\d{2})Z/);
  const issued = rcvd && MONTHS[rcvd[2]!] !== undefined ? new Date(Date.UTC(2000 + Number(rcvd[3]), MONTHS[rcvd[2]!]!, Number(rcvd[1]), Number(rcvd[4]), Number(rcvd[5]))) : now;
  const ref = text.match(/^\s*([A-Z]{4,}\/TX\/\d+\/\d{4})/m)?.[1] ?? null;
  const out: ParsedTelex = { issued: issued.toISOString(), ref, entries: [], saving: [], skipped: [] };
  let type = "";
  let grounded = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const t = line.trim();
    if (!t || /^_+$/.test(t)) continue;
    const sav = t.match(/^\d+\.\s*(PK-[A-Z]{3}\s+PSE\s+UTIL.*)$/);
    if (sav) {
      out.saving.push(sav[1]!);
      continue;
    }
    const head = t.match(/^\d+\.\s+([A-Z0-9-]{3,8})\b\s*(.*)$/);
    if (head && !/^\d/.test(head[1]!)) {
      type = head[1]!;
      grounded = false;
      // A heading can carry an entry on the same line: "7. A332  13OCT25-30DEC26  GPM C01 CHECK … | CGK"
      const rest = head[2]!.trim();
      if (!/^\S*\d\S*-\S+\s/.test(rest)) continue;
      parseEntry(rest, line);
      continue;
    }
    if (/^GROUNDED$/.test(t)) {
      grounded = true;
      continue;
    }
    if (/^(NIL MTC|PROLONG|PSE |SUBJ |\.|[A-Z]{3}\/[A-Z]{3}|[A-Z0-9]{6} RCVD|[A-Z]{7}( [A-Z]{7})*$)/.test(t) || /^(MON|TUE|WED|THU|FRI|SAT|SUN)\//.test(t)) continue;
    if (grounded && /^([A-Z]{3}\s+)+(GROUNDED\s+)?-\s*/.test(t)) {
      const [regsPart, ...restParts] = t.split(/\s+-\s+/);
      const rest = restParts.join(" - ");
      const [reason, sta] = rest.split("|").map((x) => x.trim());
      for (const r of regsPart!.split(/\s+/).filter((x) => /^[A-Z]{3}$/.test(x) && x !== "AND")) {
        out.entries.push({ reg3: r, type, from: issued.toISOString(), until: null, reason: reason ?? "GROUNDED", station: sta || null, grounded: true, line });
      }
      continue;
    }
    if (/^\S*\d\S*-\S+\s+[A-Z]{3}\s/.test(t)) parseEntry(t, line);
    else if (/\d/.test(t) && /\|/.test(t)) out.skipped.push(t);
  }
  return out;

  function parseEntry(t: string, line: string) {
    const m = t.match(/^(\S+)\s+([A-Z]{3})\s+(.*?)(?:\s*\|\s*([A-Z]{3}))?\s*$/);
    const per = m && parsePeriod(m[1]!, issued);
    if (!m || !per) {
      out.skipped.push(t);
      return;
    }
    out.entries.push({ reg3: m[2]!, type, from: per.from.toISOString(), until: per.until.toISOString(), reason: m[3]!.trim(), station: m[4] ?? null, grounded: false, line });
  }
}

/** Where an imported entry stands now. */
export function entryState(e: { from: string; until: string | null }, now = Date.now()): "scheduled" | "active" | "ended" {
  if (Date.parse(e.from) > now) return "scheduled";
  if (e.until && Date.parse(e.until) <= now) return "ended";
  return "active";
}

export const TELEX_NOTE = "Auto AOG: MCC TELEX";
